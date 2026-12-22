// Picks a transport by endpoint scheme; fcm: is reserved for later.

import { isApnsEndpoint } from './apns-push.js';
import type { Pusher, PushPayload, PushSendResult, PushSubscriptionJSON } from './pusher.js';

export interface PushTransports {
  web?: Pusher;
  apns?: Pusher;
  fcm?: Pusher;
}

// A missing transport answers `error`, never `gone`: nothing gets pruned.
export class RoutingPusher implements Pusher {
  readonly name: string;

  constructor(private readonly transports: PushTransports) {
    this.name = [transports.web?.name, transports.apns?.name, transports.fcm?.name].filter(Boolean).join('+');
  }

  async send(subscription: PushSubscriptionJSON, payload: PushPayload): Promise<PushSendResult> {
    const endpoint = subscription.endpoint;
    const transport = isApnsEndpoint(endpoint)
      ? this.transports.apns
      : endpoint.startsWith('fcm:')
        ? this.transports.fcm
        : this.transports.web;
    if (!transport) return { outcome: 'error' };
    return transport.send(subscription, payload);
  }
}
