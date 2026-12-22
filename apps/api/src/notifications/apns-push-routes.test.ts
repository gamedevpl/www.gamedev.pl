import { beforeEach, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { InMemoryStore, type User } from '../platform/store.js';
import { APNS_MAX_DEVICES, registerApnsPushRoutes } from './apns-push-routes.js';

const token = 'AB'.repeat(32);
const headers = { 'x-test-uid': 'g:me' };

// Stands in for the session / OAuth hook, which sets request.user.
async function buildApp(opts: { store: InMemoryStore }) {
  const app = Fastify();
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const uid = request.headers['x-test-uid'];
    request.user = typeof uid === 'string' ? ({ uid } as User) : null;
  });
  await registerApnsPushRoutes(app, opts);
  return app;
}

describe('APNs device registration', () => {
  let store: InMemoryStore;
  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
  });

  const endpoints = async () => (await store.listPushSubscriptions('g:me')).map((s) => s.endpoint).sort();

  it('requires a signed-in caller', async () => {
    const app = await buildApp({ store });
    for (const url of ['/api/push/apns/register', '/api/push/apns/unregister']) {
      const res = await app.inject({ method: 'POST', url, payload: { token, environment: 'production' } });
      expect(res.statusCode).toBe(401);
    }
    await app.close();
  });

  it('registers idempotently, moves between environments and unregisters', async () => {
    const app = await buildApp({ store });
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
    expect((await post('/api/push/apns/register', { token, environment: 'sandbox' })).statusCode).toBe(200);
    await post('/api/push/apns/register', { token, environment: 'sandbox' });
    expect(await endpoints()).toEqual([`apns:sandbox:${token.toLowerCase()}`]);
    await post('/api/push/apns/register', { token, environment: 'production' });
    expect(await endpoints()).toEqual([`apns:production:${token.toLowerCase()}`]);
    expect((await post('/api/push/apns/unregister', { token })).statusCode).toBe(200);
    expect(await endpoints()).toEqual([]);
    await app.close();
  });

  it('rejects malformed tokens and environments', async () => {
    const app = await buildApp({ store });
    for (const payload of [
      { token: 'xyz', environment: 'production' },
      { token: 'ab'.repeat(10), environment: 'production' },
      { token, environment: 'staging' },
      { token: 'https://fcm.googleapis.com/fcm/send/x', environment: 'production' },
    ]) {
      const res = await app.inject({ method: 'POST', url: '/api/push/apns/register', headers, payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(await endpoints()).toEqual([]);
    await app.close();
  });

  it('keeps at most the cap of devices, evicting the oldest', async () => {
    const app = await buildApp({ store });
    for (let i = 0; i <= APNS_MAX_DEVICES; i += 1) {
      const device = i.toString(16).padStart(2, '0').repeat(32);
      await app.inject({
        method: 'POST',
        url: '/api/push/apns/register',
        headers,
        payload: { token: device, environment: 'production' },
      });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const left = await endpoints();
    expect(left).toHaveLength(APNS_MAX_DEVICES);
    expect(left).not.toContain(`apns:production:${'00'.repeat(32)}`);
    await app.close();
  });
});
