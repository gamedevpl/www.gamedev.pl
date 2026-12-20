import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';

function authHeaders(uid: string) {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

describe('Expo tokens from the Studio app', () => {
  const token = 'ExponentPushToken[abcdEFGH1234_-xy]';
  let store: InMemoryStore;
  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
  });

  it('require a signed-in caller', async () => {
    const app = await buildApp({ store, sessionSecret });
    for (const url of ['/api/push/expo/register', '/api/push/expo/unregister']) {
      const res = await app.inject({ method: 'POST', url, payload: { token } });
      expect(res.statusCode).toBe(401);
    }
    await app.close();
  });

  it('register stores the install under the caller and unregister removes it', async () => {
    const app = await buildApp({ store, sessionSecret });
    const register = await app.inject({
      method: 'POST',
      url: '/api/push/expo/register',
      headers: authHeaders('g:me'),
      payload: { token },
    });
    expect(register.statusCode).toBe(200);
    expect((await store.listPushSubscriptions('g:me')).map((s) => s.endpoint)).toEqual([`expo:${token}`]);

    // Idempotent: the app re-registers on every launch.
    await app.inject({
      method: 'POST',
      url: '/api/push/expo/register',
      headers: authHeaders('g:me'),
      payload: { token },
    });
    expect(await store.listPushSubscriptions('g:me')).toHaveLength(1);

    const unregister = await app.inject({
      method: 'POST',
      url: '/api/push/expo/unregister',
      headers: authHeaders('g:me'),
      payload: { token },
    });
    expect(unregister.statusCode).toBe(200);
    expect(await store.listPushSubscriptions('g:me')).toEqual([]);
    await app.close();
  });

  it('rejects anything that is not an Expo push token', async () => {
    const app = await buildApp({ store, sessionSecret });
    for (const bad of ['https://fcm.googleapis.com/fcm/send/x', 'ExponentPushToken[]', '']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/push/expo/register',
        headers: authHeaders('g:me'),
        payload: { token: bad },
      });
      expect(res.statusCode, bad).toBe(400);
    }
    expect(await store.listPushSubscriptions('g:me')).toEqual([]);
    await app.close();
  });
});
