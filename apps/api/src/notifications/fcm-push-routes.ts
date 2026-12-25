// Studio app FCM (Android) devices; session or app OAuth token.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Store } from '../platform/store.js';
import { FCM_SUBSCRIPTION_KEYS, fcmEndpoint, isFcmDeviceToken, isFcmEndpoint, normalizeFcmToken } from './fcm-push.js';

// Past this many Android devices per account the oldest registration is dropped.
export const FCM_MAX_DEVICES = 10;

const TokenSchema = z
  .string()
  .max(4096)
  .transform(normalizeFcmToken)
  .refine(isFcmDeviceToken, { message: 'invalid FCM registration token' });

const TokenBodySchema = z.object({ token: TokenSchema });

export async function registerFcmPushRoutes(app: FastifyInstance, options: { store: Store }): Promise<void> {
  const { store } = options;

  app.post('/api/push/fcm/register', async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    const parsed = TokenBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid request' });
    }
    const uid = request.user.uid;
    const endpoint = fcmEndpoint(parsed.data.token);
    const devices = (await store.listPushSubscriptions(uid))
      .filter((sub) => isFcmEndpoint(sub.endpoint) && sub.endpoint !== endpoint)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const stale of devices.slice(0, Math.max(0, devices.length - (FCM_MAX_DEVICES - 1)))) {
      await store.deletePushSubscription(uid, stale.endpoint);
    }
    await store.savePushSubscription(uid, { endpoint, keys: { ...FCM_SUBSCRIPTION_KEYS } });
    return reply.send({ ok: true });
  });

  app.post('/api/push/fcm/unregister', async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    const parsed = TokenBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid request' });
    }
    await store.deletePushSubscription(request.user.uid, fcmEndpoint(parsed.data.token));
    return reply.send({ ok: true });
  });
}
