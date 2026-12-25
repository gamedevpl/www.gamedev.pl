// Studio app APNs and FCM devices; session or app OAuth token.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Store } from '../platform/store.js';
import {
  APNS_ENVIRONMENTS,
  APNS_SUBSCRIPTION_KEYS,
  apnsEndpoint,
  isApnsDeviceToken,
  isApnsEndpoint,
  normalizeApnsToken,
} from './apns-push.js';
import { registerFcmPushRoutes } from './fcm-push-routes.js';

// Past this many devices per account the oldest registration is dropped.
export const APNS_MAX_DEVICES = 10;

const TokenSchema = z
  .string()
  .max(256)
  .transform(normalizeApnsToken)
  .refine(isApnsDeviceToken, { message: 'invalid APNs device token' });

const RegisterSchema = z.object({ token: TokenSchema, environment: z.enum(APNS_ENVIRONMENTS) });
const UnregisterSchema = z.object({ token: TokenSchema });

export async function registerApnsPushRoutes(app: FastifyInstance, options: { store: Store }): Promise<void> {
  const { store } = options;

  app.post('/api/push/apns/register', async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    const parsed = RegisterSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid request' });
    }
    const uid = request.user.uid;
    const { token, environment } = parsed.data;
    const endpoint = apnsEndpoint(environment, token);
    const devices = (await store.listPushSubscriptions(uid))
      .filter((sub) => isApnsEndpoint(sub.endpoint) && sub.endpoint !== endpoint)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const stale of devices.slice(0, Math.max(0, devices.length - (APNS_MAX_DEVICES - 1)))) {
      await store.deletePushSubscription(uid, stale.endpoint);
    }
    // A token lives in one environment; drop the other copy.
    const other = APNS_ENVIRONMENTS.find((env) => env !== environment)!;
    await store.deletePushSubscription(uid, apnsEndpoint(other, token));
    await store.savePushSubscription(uid, { endpoint, keys: { ...APNS_SUBSCRIPTION_KEYS } });
    return reply.send({ ok: true });
  });

  app.post('/api/push/apns/unregister', async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    const parsed = UnregisterSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid request' });
    }
    for (const environment of APNS_ENVIRONMENTS) {
      await store.deletePushSubscription(request.user.uid, apnsEndpoint(environment, parsed.data.token));
    }
    return reply.send({ ok: true });
  });

  await registerFcmPushRoutes(app, options);
}
