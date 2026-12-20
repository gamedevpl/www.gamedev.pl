// Studio app installs (docs/mobile-app.md); session or the app's OAuth token.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Store } from '../platform/store.js';
import { EXPO_SUBSCRIPTION_KEYS, expoEndpoint, isExpoPushToken } from './expo-push.js';

const ExpoTokenSchema = z.object({
  token: z.string().max(256).refine(isExpoPushToken, { message: 'invalid Expo push token' }),
});

export async function registerExpoPushRoutes(app: FastifyInstance, options: { store: Store }): Promise<void> {
  const { store } = options;
  app.post('/api/push/expo/register', async (request, reply) => {
    if (!request.user) {
      return reply.status(401).send({ error: 'authentication required' });
    }
    const parsed = ExpoTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid token' });
    }
    await store.savePushSubscription(request.user.uid, {
      endpoint: expoEndpoint(parsed.data.token),
      keys: { ...EXPO_SUBSCRIPTION_KEYS },
    });
    return reply.send({ ok: true });
  });

  app.post('/api/push/expo/unregister', async (request, reply) => {
    if (!request.user) {
      return reply.status(401).send({ error: 'authentication required' });
    }
    const parsed = ExpoTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid token' });
    }
    await store.deletePushSubscription(request.user.uid, expoEndpoint(parsed.data.token));
    return reply.send({ ok: true });
  });
}
