import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { InMemoryStore } from './store.js';

const sessionSecret = 'dev-session-secret-change-me';
const ownerUid = 'g:owner-user';

describe('publicPlaySlugs cache resilience', () => {
  it('does not poison publicPlaySlugs cache when the store fails on cold start', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: ownerUid });
    await store.setPublicPlaySlugs(['promo-game'], ownerUid);
    const originalGet = store.getPublicPlayConfig.bind(store);
    let failNext = true;
    store.getPublicPlayConfig = async () => {
      if (failNext) {
        failNext = false;
        throw new Error('transient store failure');
      }
      return originalGet();
    };

    const app = await buildApp({
      store,
      sessionSecret,
      betaAllowedUids: ownerUid,
      publicPlayTtlMs: 60_000,
      publicPlaySlugs: 'fallback-game',
    });

    const first = await app.inject({ method: 'GET', url: '/api/health' });
    expect(first.json()).toMatchObject({ publicPlaySlugs: ['fallback-game'] });

    const second = await app.inject({ method: 'GET', url: '/api/health' });
    expect(second.json()).toMatchObject({ publicPlaySlugs: ['promo-game'] });
    await app.close();
  });
});
