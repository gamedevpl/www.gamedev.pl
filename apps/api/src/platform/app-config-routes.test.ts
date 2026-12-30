import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG_CACHE_CONTROL, registerAppConfigRoutes } from './app-config-routes.js';
import { buildApp } from './app.js';
import { InMemoryStore, type CreationLimits } from './store.js';

const sessionSecret = 'dev-session-secret-change-me';

const ALL_ON = {
  play: { ios: { published: true, drafts: true }, android: { published: true, drafts: true } },
};

describe('GET /api/app/config', () => {
  it('answers every lane on by default, without a session, with a short public cache', async () => {
    const app = await buildApp({ store: new InMemoryStore(), sessionSecret });
    const res = await app.inject({ method: 'GET', url: '/api/app/config' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(ALL_ON);
    expect(res.headers['cache-control']).toBe(APP_CONFIG_CACHE_CONTROL);
    await app.close();
  });

  it('reflects a paused lane from the stored limits', async () => {
    const store = new InMemoryStore();
    await store.setCreationLimits({ appPlayDraftsIosPaused: true, appPlayPublishedAndroidPaused: true }, 'test');
    const app = await buildApp({ store, sessionSecret });
    const res = await app.inject({ method: 'GET', url: '/api/app/config' });
    expect(res.json()).toEqual({
      play: { ios: { published: true, drafts: false }, android: { published: false, drafts: true } },
    });
    await app.close();
  });

  it('passes the beta wall, since the app asks before sign-in', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:owner' });
    const app = await buildApp({ store, sessionSecret, betaAllowedUids: 'g:owner' });
    expect((await app.inject({ method: 'GET', url: '/api/catalog' })).statusCode).toBe(401);
    const res = await app.inject({ method: 'GET', url: '/api/app/config' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(ALL_ON);
    await app.close();
  });

  it('answers 503 rather than guessing when the limits were never readable', async () => {
    const app = Fastify();
    registerAppConfigRoutes(app, {
      store: {
        getCreationLimits: async () => {
          throw new Error('firestore down');
        },
      },
    });
    const res = await app.inject({ method: 'GET', url: '/api/app/config' });
    expect(res.statusCode).toBe(503);
    expect(res.headers['cache-control']).toBe('no-store');
    await app.close();
  });

  it('serves the last known answer when a later read fails', async () => {
    let clock = 0;
    let fail = false;
    const app = Fastify();
    registerAppConfigRoutes(app, {
      now: () => clock,
      ttlMs: 10,
      store: {
        getCreationLimits: async () => {
          if (fail) throw new Error('firestore down');
          return { appPlayPublishedIosPaused: true } as CreationLimits;
        },
      },
    });
    const first = await app.inject({ method: 'GET', url: '/api/app/config' });
    fail = true;
    clock = 100;
    const second = await app.inject({ method: 'GET', url: '/api/app/config' });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(second.json().play.ios.published).toBe(false);
    await app.close();
  });

  it('waits a TTL after a failed read before trying again, warm or cold', async () => {
    let clock = 0;
    let reads = 0;
    let fail = true;
    const app = Fastify();
    registerAppConfigRoutes(app, {
      now: () => clock,
      ttlMs: 10,
      store: {
        getCreationLimits: async () => {
          reads += 1;
          if (fail) throw new Error('firestore down');
          return null;
        },
      },
    });
    for (let i = 0; i < 4; i += 1) {
      expect((await app.inject({ method: 'GET', url: '/api/app/config' })).statusCode).toBe(503);
    }
    expect(reads).toBe(1);
    clock = 11;
    fail = false;
    expect((await app.inject({ method: 'GET', url: '/api/app/config' })).statusCode).toBe(200);
    expect(reads).toBe(2);
    clock = 30;
    fail = true;
    for (let i = 0; i < 4; i += 1) {
      expect((await app.inject({ method: 'GET', url: '/api/app/config' })).json()).toEqual(ALL_ON);
    }
    expect(reads).toBe(3);
    await app.close();
  });
});
