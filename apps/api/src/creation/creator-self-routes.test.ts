import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../platform/app.js';
import { InMemoryStore } from '../platform/store.js';
import type { GitHubClient } from '../catalog/github-client.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';

const sessionSecret = 'dev-session-secret-change-me';

async function createApp(store = new InMemoryStore()): Promise<FastifyInstance> {
  const githubClient = { getCatalog: async () => [] } as unknown as GitHubClient;
  return buildApp({
    store,
    sessionSecret,
    submissionRoutes: {
      githubToken: 'token',
      submissionTokenSecret: 'secret',
      githubClient,
      snapshotReader: null,
      dailySubmissionQuota: 5,
      dailyImprovementQuota: 2,
      managedAvailabilityGate: null,
    },
  });
}

const authHeaders = { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken('g:test-user', sessionSecret)}` };
const today = () => new Date().toISOString().slice(0, 10);

describe('a guard that sends the rejection itself must leave the handler replying once', () => {
  it('replies exactly once to /api/me/quota with no session', async () => {
    const app = await createApp();
    let sends = 0;
    app.addHook('onSend', async () => {
      sends += 1;
    });

    const res = await app.inject({ method: 'GET', url: '/api/me/quota' });
    expect(res.statusCode).toBe(401);
    expect(sends).toBe(1);

    await app.close();
  });
});

describe('GET /api/me/quota reports every daily allowance the studio spends', () => {
  it('reads each counter against its limit without spending any', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:test-user' });
    await store.checkAndIncrementQuota('g:test-user', today(), 5, 'submissions');
    await store.checkAndIncrementQuota('g:test-user', today(), 2, 'improvements');
    await store.checkAndIncrementQuota('g:test-user', today(), 20, 'refines');
    await store.checkAndIncrementQuota('g:test-user', today(), 20, 'refines');
    await store.checkAndIncrementQuota('g:test-user', today(), 10, 'optionImages');
    const app = await createApp(store);

    const expected = {
      submissions: { used: 1, limit: 5 },
      improvements: { used: 1, limit: 2 },
      refines: { used: 2, limit: 20 },
      optionImages: { used: 1, limit: 10 },
    };
    const first = await app.inject({ method: 'GET', url: '/api/me/quota', headers: authHeaders });
    expect(first.json()).toEqual(expected);
    const second = await app.inject({ method: 'GET', url: '/api/me/quota', headers: authHeaders });
    expect(second.json()).toEqual(expected);

    await app.close();
  });

  it('takes the option image limit from the stored creation limits', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:test-user' });
    await store.setCreationLimits({ dailyOptionImageUserCap: 3 }, 'admin');
    const app = await createApp(store);

    const res = await app.inject({ method: 'GET', url: '/api/me/quota', headers: authHeaders });
    expect(res.json().optionImages).toEqual({ used: 0, limit: 3 });

    await app.close();
  });

  it('reports no ceiling on any counter for a trusted account', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:test-user', tier: 'trusted' });
    const app = await createApp(store);

    const res = await app.inject({ method: 'GET', url: '/api/me/quota', headers: authHeaders });
    const none = { used: 0, limit: null };
    expect(res.json()).toEqual({ submissions: none, improvements: none, refines: none, optionImages: none });

    await app.close();
  });
});
