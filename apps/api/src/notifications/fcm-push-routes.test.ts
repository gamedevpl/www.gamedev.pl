import { beforeEach, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { InMemoryStore, type User } from '../platform/store.js';
import { apnsEndpoint } from './apns-push.js';
import { FCM_MAX_DEVICES, registerFcmPushRoutes } from './fcm-push-routes.js';

const token = 'cX1y2Z3:APA91b' + 'Q'.repeat(140);
const headers = { 'x-test-uid': 'g:me' };

// Stands in for the session / OAuth hook, which sets request.user.
async function buildApp(opts: { store: InMemoryStore }) {
  const app = Fastify();
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const uid = request.headers['x-test-uid'];
    request.user = typeof uid === 'string' ? ({ uid } as User) : null;
  });
  await registerFcmPushRoutes(app, opts);
  return app;
}

describe('FCM device registration', () => {
  let store: InMemoryStore;
  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
  });

  const endpoints = async () => (await store.listPushSubscriptions('g:me')).map((s) => s.endpoint).sort();

  it('requires a signed-in caller', async () => {
    const app = await buildApp({ store });
    for (const url of ['/api/push/fcm/register', '/api/push/fcm/unregister']) {
      const res = await app.inject({ method: 'POST', url, payload: { token } });
      expect(res.statusCode).toBe(401);
    }
    await app.close();
  });

  it('registers idempotently, keeps APNs devices and unregisters', async () => {
    const apns = apnsEndpoint('production', 'ab'.repeat(32));
    await store.savePushSubscription('g:me', { endpoint: apns, keys: { p256dh: '', auth: '' } });
    const app = await buildApp({ store });
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
    expect((await post('/api/push/fcm/register', { token: ` ${token} ` })).statusCode).toBe(200);
    await post('/api/push/fcm/register', { token });
    expect(await endpoints()).toEqual([apns, `fcm:${token}`]);
    expect((await post('/api/push/fcm/unregister', { token })).statusCode).toBe(200);
    expect(await endpoints()).toEqual([apns]);
    await app.close();
  });

  it('rejects malformed tokens', async () => {
    const app = await buildApp({ store });
    for (const payload of [
      {},
      { token: 'short' },
      { token: `${token} trailing` },
      { token: 'https://fcm.googleapis.com/fcm/send/abcdefghijklmnopqrstuvwxyz0123456789' },
      { token: 'a'.repeat(5000) },
    ]) {
      const res = await app.inject({ method: 'POST', url: '/api/push/fcm/register', headers, payload });
      expect(res.statusCode, JSON.stringify(payload).slice(0, 80)).toBe(400);
    }
    expect(await endpoints()).toEqual([]);
    await app.close();
  });

  it('keeps at most the cap of devices, evicting the oldest', async () => {
    const app = await buildApp({ store });
    for (let i = 0; i <= FCM_MAX_DEVICES; i += 1) {
      await app.inject({
        method: 'POST',
        url: '/api/push/fcm/register',
        headers,
        payload: { token: `device${i}:${'z'.repeat(60)}` },
      });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const left = await endpoints();
    expect(left).toHaveLength(FCM_MAX_DEVICES);
    expect(left).not.toContain(`fcm:device0:${'z'.repeat(60)}`);
    expect(left).toContain(`fcm:device${FCM_MAX_DEVICES}:${'z'.repeat(60)}`);
    await app.close();
  });
});
