// Android push straight to FCM HTTP v1; devices are `fcm:<token>` subscriptions.

import { GoogleAuth } from 'google-auth-library';
import type { Pusher, PushPayload, PushSendResult, PushSubscriptionJSON } from './pusher.js';

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const FCM_ORIGIN = 'https://fcm.googleapis.com';
// The app must create an Android channel with this id.
export const FCM_ANDROID_CHANNEL_ID = 'default';
export const FCM_SUBSCRIPTION_KEYS = { p256dh: '', auth: '' } as const;
export const FCM_TIMEOUT_MS = 10_000;

const FCM_PREFIX = 'fcm:';
// Opaque FCM registration token alphabet and length bounds.
const TOKEN_PATTERN = /^[A-Za-z0-9_:-]{32,4096}$/;
// FcmError codes meaning the token is dead for this app.
const DEAD_TOKEN_CODES = new Set(['UNREGISTERED', 'SENDER_ID_MISMATCH']);

export function normalizeFcmToken(token: string): string {
  return token.trim();
}

export function isFcmDeviceToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export function fcmEndpoint(token: string): string {
  return `${FCM_PREFIX}${token}`;
}

export function isFcmEndpoint(endpoint: string): boolean {
  return endpoint.startsWith(FCM_PREFIX);
}

export function parseFcmEndpoint(endpoint: string): { token: string } | null {
  if (!isFcmEndpoint(endpoint)) return null;
  const token = endpoint.slice(FCM_PREFIX.length);
  return isFcmDeviceToken(token) ? { token } : null;
}

// HTTP v1 message; data carries the APNs payload's url and tag.
export function fcmMessage(token: string, payload: PushPayload) {
  return {
    message: {
      token,
      notification: { title: payload.title, body: payload.body },
      data: { url: payload.url, tag: payload.tag },
      android: {
        priority: 'HIGH',
        notification: {
          channel_id: FCM_ANDROID_CHANNEL_ID,
          // Same tag replaces the shown notification, like apns-collapse-id.
          tag: payload.tag.slice(0, 64),
          sound: 'default',
        },
      },
    },
  };
}

export interface FcmConfig {
  // Resolved lazily so a missing project never blocks startup.
  projectId: () => Promise<string>;
  // OAuth access token with the firebase.messaging scope.
  accessToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  // Hears why FCM refused a send; never sees any token.
  onRejected?: (status: number, reason: string) => void;
}

function logRejected(status: number, reason: string): void {
  console.warn(`FCM rejected a push: status=${status} reason=${reason || 'unknown'}`);
}

interface FcmErrorBody {
  status: string;
  errorCode: string;
  tokenViolation: boolean;
}

function readError(body: string): FcmErrorBody {
  const clean = (value: unknown) => (typeof value === 'string' ? value.replace(/[^A-Za-z0-9_]/g, '').slice(0, 64) : '');
  try {
    const error = (JSON.parse(body) as { error?: { status?: unknown; message?: unknown; details?: unknown } }).error;
    const details = Array.isArray(error?.details) ? (error.details as Array<Record<string, unknown>>) : [];
    const errorCode = clean(details.find((d) => typeof d?.errorCode === 'string')?.errorCode);
    const violations = details.flatMap((d) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations : []));
    const tokenViolation =
      violations.some((v) => (v as { field?: unknown })?.field === 'message.token') ||
      (typeof error?.message === 'string' && /registration token/i.test(error.message));
    return { status: clean(error?.status), errorCode, tokenViolation };
  } catch {
    return { status: '', errorCode: '', tokenViolation: false };
  }
}

export class FcmPusher implements Pusher {
  readonly name = 'fcm';
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly config: FcmConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? FCM_TIMEOUT_MS;
  }

  async send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<PushSendResult> {
    const device = parseFcmEndpoint(subscription.endpoint);
    if (!device) return isFcmEndpoint(subscription.endpoint) ? { outcome: 'gone' } : { outcome: 'error' };
    try {
      const [projectId, accessToken] = await Promise.all([this.config.projectId(), this.config.accessToken()]);
      const response = await this.fetchImpl(
        `${FCM_ORIGIN}/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
          body: JSON.stringify(fcmMessage(device.token, payload)),
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      if (response.ok) return { outcome: 'sent' };
      const error = readError(await response.text().catch(() => ''));
      (this.config.onRejected ?? logRejected)(response.status, error.errorCode || error.status);
      const dead =
        response.status === 404 ||
        DEAD_TOKEN_CODES.has(error.errorCode) ||
        ((error.errorCode === 'INVALID_ARGUMENT' || error.status === 'INVALID_ARGUMENT') && error.tokenViolation);
      if (dead) return { outcome: 'gone' };
      return { outcome: 'error', status: response.status };
    } catch {
      return { outcome: 'error' };
    }
  }
}

// Runtime identity: Application Default Credentials (the metadata server on Cloud Run).
function runtimeCredentials(env: NodeJS.ProcessEnv): Pick<FcmConfig, 'projectId' | 'accessToken'> {
  const auth = new GoogleAuth({ scopes: [FCM_SCOPE] });
  const configured = env.GOOGLE_CLOUD_PROJECT?.trim();
  let project: Promise<string> | null = null;
  return {
    projectId: () => {
      project ??= configured
        ? Promise.resolve(configured)
        : auth.getProjectId().catch((err: unknown) => {
            project = null;
            throw err;
          });
      return project;
    },
    // google-auth-library caches the token and refreshes it before expiry.
    accessToken: async () => {
      const token = await auth.getAccessToken();
      if (!token) throw new Error('no access token');
      return token;
    },
  };
}

let cached: FcmPusher | undefined;

// Off unless FCM_ENABLED=true; never throws.
export function createFcmPusherFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  credentials: (env: NodeJS.ProcessEnv) => Pick<FcmConfig, 'projectId' | 'accessToken'> = runtimeCredentials,
): FcmPusher | undefined {
  if (env.FCM_ENABLED !== 'true') return undefined;
  if (credentials !== runtimeCredentials) return new FcmPusher(credentials(env));
  cached ??= new FcmPusher(credentials(env));
  return cached;
}
