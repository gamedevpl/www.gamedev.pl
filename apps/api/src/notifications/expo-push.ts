// Native app push via the Expo Push API. Tokens are stored as push
// subscriptions with endpoint `expo:<token>`, so fan-out, pruning and erasure apply.

import type { Pusher, PushPayload, PushSendResult, PushSubscriptionJSON } from './pusher.js';

export const EXPO_ENDPOINT_PREFIX = 'expo:';
export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';

const EXPO_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/;

export function isExpoPushToken(token: string): boolean {
  return EXPO_TOKEN_PATTERN.test(token);
}

export function expoEndpoint(token: string): string {
  return `${EXPO_ENDPOINT_PREFIX}${token}`;
}

export function isExpoEndpoint(endpoint: string): boolean {
  return endpoint.startsWith(EXPO_ENDPOINT_PREFIX);
}

export const EXPO_SUBSCRIPTION_KEYS = { p256dh: '', auth: '' } as const;

type ExpoTicket = { status: 'ok'; id?: string } | { status: 'error'; message?: string; details?: { error?: string } };

export interface ExpoPusherConfig {
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

export class ExpoPusher implements Pusher {
  readonly name = 'expo';
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: ExpoPusherConfig = {}) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<PushSendResult> {
    if (!isExpoEndpoint(subscription.endpoint)) return { outcome: 'error' };
    const token = subscription.endpoint.slice(EXPO_ENDPOINT_PREFIX.length);
    if (!isExpoPushToken(token)) return { outcome: 'gone' };
    const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
    if (this.config.accessToken) headers.authorization = `Bearer ${this.config.accessToken}`;
    try {
      const response = await this.fetchImpl(EXPO_PUSH_SEND_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: token,
          title: payload.title,
          body: payload.body,
          sound: 'default',
          data: { url: payload.url, tag: payload.tag },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return { outcome: 'error', status: response.status };
      const body = (await response.json()) as { data?: ExpoTicket };
      const ticket = body.data;
      if (ticket?.status === 'ok') return { outcome: 'sent' };
      // App removed or token rotated: prune, like a browser 410.
      if (ticket?.details?.error === 'DeviceNotRegistered') return { outcome: 'gone' };
      return { outcome: 'error' };
    } catch {
      return { outcome: 'error' };
    }
  }
}

// A missing transport answers `error`, never `gone`, so nothing is pruned by mistake.
export class RoutingPusher implements Pusher {
  readonly name: string;

  constructor(private readonly transports: { web?: Pusher; expo?: Pusher }) {
    this.name = [transports.web?.name, transports.expo?.name].filter(Boolean).join('+');
  }

  async send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<PushSendResult> {
    const transport = isExpoEndpoint(subscription.endpoint) ? this.transports.expo : this.transports.web;
    if (!transport) return { outcome: 'error' };
    return transport.send(subscription, payload);
  }
}
