import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StepUpAction } from '@gamedevpl/contract';
import { buildApp } from './app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { stepUpHeader } from './step-up.harness.js';
import { InMemoryStore } from './store.js';
import { mintToken } from './submission-token.js';

const sessionSecret = 'dev-session-secret-change-me';
const tokenSecret = 'dev-token-secret';
const headers = { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken('g:ada', sessionSecret)}` };

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
  vi.unstubAllEnvs();
});

async function setup(mode: string) {
  vi.stubEnv('STEP_UP', mode);
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:ada', email: 'ada@example.com' });
  await store.createSubmission(7, 'g:ada', 'Sky');
  await store.setSubmissionSlug(7, 'sky');
  await store.ensureGameAccess('sky', 'g:ada', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const app = await buildApp({ store, sessionSecret, submissionRoutes: { submissionTokenSecret: tokenSecret } });
  apps.push(app);
  return { app, store };
}

interface Case {
  action: StepUpAction;
  resource: string;
  method: 'GET' | 'POST' | 'DELETE';
  url: string;
  payload?: Record<string, unknown>;
}

const CASES: Case[] = [
  {
    action: 'game.delete',
    resource: 'sky',
    method: 'POST',
    url: `/api/submissions/${mintToken(7, tokenSecret)}/delete-game`,
    payload: { confirmation: 'sky' },
  },
  {
    action: 'account.delete',
    resource: 'account',
    method: 'DELETE',
    url: '/api/me/account',
    payload: { confirmation: 'DELETE' },
  },
  {
    action: 'credential.create',
    resource: 'access-token',
    method: 'POST',
    url: '/api/me/access-tokens',
    payload: { name: 'ci', expiresInDays: 30 },
  },
  { action: 'credential.create', resource: 'agent-key', method: 'POST', url: '/api/me/creator-agent-key' },
  // The first key is issued on read.
  { action: 'credential.create', resource: 'agent-key', method: 'GET', url: '/api/me/creator-agent-key' },
  {
    action: 'profile.handle',
    resource: 'account',
    method: 'POST',
    url: '/api/me/profile/handle',
    payload: { handle: 'adagames' },
  },
];

async function call(app: FastifyInstance, c: Case, extra: Record<string, string> = {}) {
  return app.inject({ method: c.method, url: c.url, headers: { ...headers, ...extra }, payload: c.payload });
}

describe('STEP_UP flag on sensitive account and game actions', () => {
  it.each(CASES)('enforce refuses $url without a grant', async (c) => {
    const { app } = await setup('enforce');
    const res = await call(app, c);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'step_up_required', action: c.action, resource: c.resource });
  });

  it.each(CASES)('enforce lets $url through with a matching grant', async (c) => {
    const { app, store } = await setup('enforce');
    const res = await call(app, c, await stepUpHeader(store, 'g:ada', c.action, c.resource));
    expect(res.statusCode).toBeLessThan(300);
  });

  it.each(CASES)('report and off leave $url working', async (c) => {
    for (const mode of ['report', 'off']) {
      const { app } = await setup(mode);
      expect((await call(app, c)).statusCode).toBeLessThan(300);
    }
  });

  it('reading an existing agent key needs no confirmation', async () => {
    const { app, store } = await setup('enforce');
    await store.ensureCreatorAgentKey('g:ada', new Date().toISOString());
    const res = await app.inject({ method: 'GET', url: '/api/me/creator-agent-key', headers });
    expect(res.statusCode).toBe(200);
  });

  it('sends the owner a security notice for a new access key and a scheduled deletion', async () => {
    const { app, store } = await setup('off');
    await call(app, CASES[2]);
    await call(app, CASES[1]);
    const types = (await store.listNotifications('g:ada')).map((n) => n.type);
    expect(types).toEqual(
      expect.arrayContaining(['security.credential_created', 'security.account_deletion_scheduled']),
    );
  });
});
