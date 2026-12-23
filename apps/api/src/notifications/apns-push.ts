// iOS push straight to APNs; devices are `apns:<env>:<token>` subscriptions.

import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { http2ApnsTransport } from './apns-http2.js';
import type { Pusher, PushPayload, PushSendResult, PushSubscriptionJSON } from './pusher.js';

export const APNS_ENVIRONMENTS = ['sandbox', 'production'] as const;
export type ApnsEnvironment = (typeof APNS_ENVIRONMENTS)[number];

export const APNS_ORIGINS: Record<ApnsEnvironment, string> = {
  sandbox: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
};

export const APNS_DEFAULT_TOPIC = 'pl.gamedev.studio';
export const APNS_SUBSCRIPTION_KEYS = { p256dh: '', auth: '' } as const;
// Apple rejects provider tokens older than an hour; refresh well before.
export const APNS_JWT_TTL_MS = 40 * 60 * 1000;

const APNS_PREFIX = 'apns:';
const TOKEN_PATTERN = /^[0-9a-f]{64,200}$/;
// Reasons meaning the device token is dead for this app.
const DEAD_TOKEN_REASONS = new Set(['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic']);

export function normalizeApnsToken(token: string): string {
  return token.trim().toLowerCase();
}

export function isApnsDeviceToken(token: string): boolean {
  return TOKEN_PATTERN.test(token) && token.length % 2 === 0;
}

export function apnsEndpoint(environment: ApnsEnvironment, token: string): string {
  return `${APNS_PREFIX}${environment}:${token}`;
}

export function isApnsEndpoint(endpoint: string): boolean {
  return endpoint.startsWith(APNS_PREFIX);
}

export function parseApnsEndpoint(endpoint: string): { environment: ApnsEnvironment; token: string } | null {
  if (!isApnsEndpoint(endpoint)) return null;
  const [environment, token] = endpoint.slice(APNS_PREFIX.length).split(':');
  if (!APNS_ENVIRONMENTS.includes(environment as ApnsEnvironment) || !token || !isApnsDeviceToken(token)) return null;
  return { environment: environment as ApnsEnvironment, token };
}

export interface ApnsRequest {
  origin: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}

export interface ApnsResponse {
  status: number;
  body: string;
}

export type ApnsTransport = (request: ApnsRequest) => Promise<ApnsResponse>;

export interface ApnsConfig {
  keyId: string;
  teamId: string;
  // PEM contents of the .p8 signing key.
  privateKey: string;
  topic?: string;
  transport?: ApnsTransport;
  now?: () => number;
  // Hears why Apple refused a send; never sees any token.
  onRejected?: (status: number, reason: string) => void;
}

function logRejected(status: number, reason: string): void {
  console.warn(`APNs rejected a push: status=${status} reason=${reason || 'unknown'}`);
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

export class ApnsPusher implements Pusher {
  readonly name = 'apns';
  private readonly key: KeyObject;
  private readonly transport: ApnsTransport;
  private readonly now: () => number;
  private jwt: { value: string; issuedAt: number } | null = null;

  constructor(private readonly config: ApnsConfig) {
    this.key = createPrivateKey(config.privateKey);
    this.transport = config.transport ?? http2ApnsTransport;
    this.now = config.now ?? Date.now;
  }

  // ES256 provider token, reused until it nears Apple's one-hour limit.
  providerToken(): string {
    const now = this.now();
    if (this.jwt && now - this.jwt.issuedAt < APNS_JWT_TTL_MS) return this.jwt.value;
    const header = base64url(JSON.stringify({ alg: 'ES256', kid: this.config.keyId }));
    const claims = base64url(JSON.stringify({ iss: this.config.teamId, iat: Math.floor(now / 1000) }));
    const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: this.key, dsaEncoding: 'ieee-p1363' });
    this.jwt = { value: `${header}.${claims}.${base64url(signature)}`, issuedAt: now };
    return this.jwt.value;
  }

  async send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<PushSendResult> {
    const device = parseApnsEndpoint(subscription.endpoint);
    if (!device) return isApnsEndpoint(subscription.endpoint) ? { outcome: 'gone' } : { outcome: 'error' };
    try {
      const response = await this.transport({
        origin: APNS_ORIGINS[device.environment],
        path: `/3/device/${device.token}`,
        headers: {
          authorization: `bearer ${this.providerToken()}`,
          'apns-topic': this.config.topic ?? APNS_DEFAULT_TOPIC,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-collapse-id': payload.tag.slice(0, 64),
        },
        body: JSON.stringify({
          aps: { alert: { title: payload.title, body: payload.body }, sound: 'default' },
          url: payload.url,
          tag: payload.tag,
        }),
      });
      if (response.status === 200) return { outcome: 'sent' };
      const reason = readReason(response.body);
      (this.config.onRejected ?? logRejected)(response.status, reason);
      if (response.status === 410 || DEAD_TOKEN_REASONS.has(reason)) return { outcome: 'gone' };
      // A rejected provider token is re-signed on the next send.
      if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') this.jwt = null;
      return { outcome: 'error', status: response.status };
    } catch {
      return { outcome: 'error' };
    }
  }
}

function readReason(body: string): string {
  try {
    const reason = (JSON.parse(body) as { reason?: unknown }).reason;
    // Apple's reasons are short identifiers; anything else is trimmed.
    return typeof reason === 'string' ? reason.replace(/[^A-Za-z0-9_]/g, '').slice(0, 64) : '';
  } catch {
    return '';
  }
}

let cached: { signature: string; pusher: ApnsPusher | undefined } | null = null;

// Off unless APNS_ENABLED=true and fully configured; never throws.
export function createApnsPusherFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  log: (message: string) => void = (message) => console.warn(message),
): ApnsPusher | undefined {
  if (env.APNS_ENABLED !== 'true') return undefined;
  const keyId = env.APNS_KEY_ID?.trim() ?? '';
  const teamId = env.APNS_TEAM_ID?.trim() ?? '';
  const privateKey = env.APNS_PRIVATE_KEY?.trim() ?? '';
  const signature = `${keyId}|${teamId}|${privateKey}`;
  if (cached?.signature === signature) return cached.pusher;
  let pusher: ApnsPusher | undefined;
  if (!keyId || !teamId || !privateKey) {
    log('APNs push disabled: APNS_KEY_ID, APNS_TEAM_ID or APNS_PRIVATE_KEY is missing');
  } else {
    try {
      pusher = new ApnsPusher({ keyId, teamId, privateKey });
    } catch {
      log('APNs push disabled: APNS_PRIVATE_KEY is not a readable .p8 key');
    }
  }
  cached = { signature, pusher };
  return pusher;
}
