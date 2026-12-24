import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import { mintAccessTokenFor } from './access-token-service.js';
import { mintSessionToken, SESSION_COOKIE_NAME, type GoogleAuthPayload } from './auth.js';
import type { AppleAuthPayload } from './apple-auth.js';
import { InMemoryStore, type User } from './store.js';
import { StepUpService, type StepUpMode } from './step-up.js';
import { stepUpHeader } from './step-up.harness.js';

const sessionSecret = 'dev-session-secret-change-me';
const cookie = (uid: string, tokenId?: string) => ({
  cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret, 3600, undefined, tokenId ? 'token' : undefined, tokenId)}`,
});

// Hands back whatever claims the test queued for the next token.
function fakeVerifier<T>() {
  const next: { payload: T | null } = { payload: null };
  return {
    next,
    verifier: {
      verifyIdToken: async () => {
        if (!next.payload) throw new Error('bad token');
        return next.payload;
      },
    },
  };
}

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
  vi.unstubAllEnvs();
});

async function setup() {
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:ada' });
  await store.upsertUser({ uid: 'g:grace' });
  await store.upsertUser({ uid: 'a:apple-sub' });
  await store.upsertUser({ uid: 'g:linked' });
  await store.setAppleSub('g:linked', 'linked-apple-sub');
  await store.ensureGameAccess('sky', 'g:ada', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const google = fakeVerifier<GoogleAuthPayload>();
  const apple = fakeVerifier<AppleAuthPayload>();
  const app = await buildApp({
    store,
    sessionSecret,
    googleAuthVerifier: google.verifier,
    appleAuthVerifier: apple.verifier,
    submissionRoutes: { submissionTokenSecret: 'dev-token-secret' },
  });
  apps.push(app);
  return { app, store, google, apple };
}

async function challenge(app: FastifyInstance, uid: string, action = 'game.transfer', resource = 'sky') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/me/step-up/challenge',
    headers: cookie(uid),
    payload: { action, resource },
  });
  return res;
}

async function offer(app: FastifyInstance, store: InMemoryStore, headers: Record<string, string> = {}) {
  const code = await store.ensureRecipientCode('g:grace', '2026-01-01T00:00:00.000Z');
  return app.inject({
    method: 'POST',
    url: '/api/me/studio/games/sky/transfer',
    headers: { ...cookie('g:ada'), ...headers },
    payload: { recipientCode: code },
  });
}

describe('step-up on game transfer', () => {
  it('refuses a transfer offer without a grant and says how to confirm', async () => {
    const { app, store } = await setup();
    const res = await offer(app, store);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({
      error: 'step_up_required',
      action: 'game.transfer',
      resource: 'sky',
      methods: ['google'],
    });
    expect(res.json().studioUrl).toMatch(/\/studio\/sky$/);
  });

  it('enforces transfers even when the STEP_UP flag is off', async () => {
    vi.stubEnv('STEP_UP', 'off');
    const { app, store } = await setup();
    expect((await offer(app, store)).statusCode).toBe(403);
  });

  it('accepts a matching grant once, never twice', async () => {
    const { app, store } = await setup();
    const header = await stepUpHeader(store, 'g:ada', 'game.transfer', 'sky');
    expect((await offer(app, store, header)).statusCode).toBe(200);
    await store.cancelGameTransferInvitation(
      'sky',
      'g:ada',
      new Date().toISOString(),
      (await store.getActiveGameTransfer('sky', new Date().toISOString()))!.invitationId,
    );
    expect((await offer(app, store, header)).statusCode).toBe(403);
  });

  it.each([
    ['another action', 'g:ada', 'game.delete', 'sky', {}],
    ['another game', 'g:ada', 'game.transfer', 'other', {}],
    ['another user', 'g:grace', 'game.transfer', 'sky', {}],
    ['an expired grant', 'g:ada', 'game.transfer', 'sky', { ttlMs: -1 }],
  ] as const)('refuses %s', async (_label, uid, action, resource, options) => {
    const { app, store } = await setup();
    const header = await stepUpHeader(store, uid, action, resource, options);
    expect((await offer(app, store, header)).statusCode).toBe(403);
  });

  it('keeps a grant when the offer fails validation first', async () => {
    const { app, store } = await setup();
    const header = await stepUpHeader(store, 'g:ada', 'game.transfer', 'sky');
    const bad = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer',
      headers: { ...cookie('g:ada'), ...header },
      payload: { recipientCode: 'not-a-code' },
    });
    expect(bad.statusCode).toBe(400);
    expect((await offer(app, store, header)).statusCode).toBe(200);
  });

  it('a personal access token cannot confirm, even holding a grant', async () => {
    const { app, store } = await setup();
    const { token } = await mintAccessTokenFor(store, { uid: 'g:ada', name: 'cli', createdByUid: 'g:ada' });
    const header = await stepUpHeader(store, 'g:ada', 'game.transfer', 'sky');
    const code = await store.ensureRecipientCode('g:grace', '2026-01-01T00:00:00.000Z');
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer',
      headers: { authorization: `Bearer ${token}`, ...header },
      payload: { recipientCode: code },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'step_up_required', methods: [] });
    expect(res.json().message).toMatch(/Studio/);

    const issued = await app.inject({
      method: 'POST',
      url: '/api/me/step-up/challenge',
      headers: { authorization: `Bearer ${token}` },
      payload: { action: 'game.transfer', resource: 'sky' },
    });
    expect(issued.statusCode).toBe(403);
    expect(issued.json().methods).toEqual([]);
  });

  it('a cookie traded for a token cannot get a challenge', async () => {
    const { app, store } = await setup();
    const { record } = await mintAccessTokenFor(store, { uid: 'g:ada', name: 'cli', createdByUid: 'g:ada' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/step-up/challenge',
      headers: cookie('g:ada', record.tokenId),
      payload: { action: 'game.transfer', resource: 'sky' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().methods).toEqual([]);
  });
});

describe('fresh provider sign-in', () => {
  const nowS = () => Math.floor(Date.now() / 1000);

  async function verify(app: FastifyInstance, uid: string, challengeId: string, method: string) {
    return app.inject({
      method: 'POST',
      url: '/api/me/step-up/verify',
      headers: cookie(uid),
      payload: { challengeId, method, proof: { idToken: 'token' } },
    });
  }

  it('turns a fresh Google sign-in with the right nonce into a usable grant', async () => {
    const { app, store, google } = await setup();
    const issued = (await challenge(app, 'g:ada')).json();
    google.next.payload = { sub: 'ada', nonce: issued.providerNonce, iat: nowS() };
    const res = await verify(app, 'g:ada', issued.challengeId, 'google');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ action: 'game.transfer', resource: 'sky' });
    expect((await offer(app, store, { 'x-step-up': res.json().grant })).statusCode).toBe(200);
  });

  it.each([
    ['a nonce from elsewhere', { sub: 'ada', nonce: 'other', iat: 0 }],
    ['a stale sign-in', { sub: 'ada', iat: -600 }],
    ['a future-dated token', { sub: 'ada', iat: 600 }],
    ['another Google account', { sub: 'grace', iat: 0 }],
  ])('rejects %s', async (_label, claims) => {
    const { app, google } = await setup();
    const issued = (await challenge(app, 'g:ada')).json();
    google.next.payload = { nonce: issued.providerNonce, ...claims, iat: nowS() + claims.iat };
    const res = await verify(app, 'g:ada', issued.challengeId, 'google');
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('step_up_failed');
  });

  it('burns a challenge on its first use', async () => {
    const { app, google } = await setup();
    const issued = (await challenge(app, 'g:ada')).json();
    google.next.payload = { sub: 'grace', nonce: issued.providerNonce, iat: nowS() };
    expect((await verify(app, 'g:ada', issued.challengeId, 'google')).statusCode).toBe(401);
    google.next.payload = { sub: 'ada', nonce: issued.providerNonce, iat: nowS() };
    expect((await verify(app, 'g:ada', issued.challengeId, 'google')).statusCode).toBe(400);
  });

  it("refuses another user's challenge", async () => {
    const { app, google } = await setup();
    const issued = (await challenge(app, 'g:ada')).json();
    google.next.payload = { sub: 'grace', nonce: issued.providerNonce, iat: nowS() };
    expect((await verify(app, 'g:grace', issued.challengeId, 'google')).statusCode).toBe(400);
  });

  it('accepts Apple for an Apple account and for a linked Apple ID', async () => {
    const { app, apple } = await setup();
    for (const [uid, sub] of [
      ['a:apple-sub', 'apple-sub'],
      ['g:linked', 'linked-apple-sub'],
    ]) {
      const issued = (await challenge(app, uid)).json();
      expect(issued.methods).toContain('apple');
      apple.next.payload = { sub, nonce: issued.providerNonce, iat: nowS() };
      expect((await verify(app, uid, issued.challengeId, 'apple')).statusCode).toBe(200);
    }
  });

  it('refuses a method the account does not have', async () => {
    const { app } = await setup();
    const issued = (await challenge(app, 'g:ada')).json();
    expect(issued.methods).toEqual(['google']);
    expect((await verify(app, 'g:ada', issued.challengeId, 'apple')).statusCode).toBe(400);
  });
});

describe('account hint from the Studio app', () => {
  const hintFor = async (app: FastifyInstance, uid: string) =>
    (await app.inject({ method: 'GET', url: '/api/auth/me', headers: cookie(uid) })).json().stepUpHint as string;

  const challengeWithHint = (app: FastifyInstance, uid: string, accountHint?: string) =>
    app.inject({
      method: 'POST',
      url: '/api/me/step-up/challenge',
      headers: cookie(uid),
      payload: { action: 'game.transfer', resource: 'sky', ...(accountHint ? { accountHint } : {}) },
    });

  it('is opaque, stable for an account and different across accounts', async () => {
    const { app } = await setup();
    const ada = await hintFor(app, 'g:ada');
    expect(ada).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(ada).not.toContain('ada');
    expect(await hintFor(app, 'g:ada')).toBe(ada);
    expect(await hintFor(app, 'g:grace')).not.toBe(ada);
    const other = new StepUpService({ store: new InMemoryStore(), codeSecret: 'another-secret' });
    expect(other.accountHint('g:ada')).not.toBe(ada);
  });

  it('issues a challenge when the hint matches the signed-in account', async () => {
    const { app } = await setup();
    const res = await challengeWithHint(app, 'g:ada', await hintFor(app, 'g:ada'));
    expect(res.statusCode).toBe(200);
    expect(res.json().challengeId).toBeTruthy();
  });

  it('answers 409 and issues nothing when the hint is for another account', async () => {
    const { app, store } = await setup();
    const create = vi.spyOn(store.stepUp, 'createChallenge');
    const res = await challengeWithHint(app, 'g:ada', await hintFor(app, 'g:grace'));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'account_mismatch' });
    expect(create).not.toHaveBeenCalled();
  });

  it('without a hint behaves as before', async () => {
    const { app } = await setup();
    const res = await challengeWithHint(app, 'g:ada');
    expect(res.statusCode).toBe(200);
    expect(res.json().methods).toEqual(['google']);
  });
});

describe('flag-gated routes', () => {
  async function gatedApp(mode: StepUpMode) {
    const store = new InMemoryStore();
    const service = new StepUpService({ store, mode });
    const app = Fastify();
    const user = { uid: 'g:ada', tier: 'approved' } as User;
    app.addHook('onRequest', async (request) => {
      request.user = user;
      request.authMethod = 'session';
    });
    const gate = service.gate('game.delete', () => 'sky');
    app.post('/act', { preHandler: gate.preHandler }, async () => ({ ok: true }));
    apps.push(app);
    return { app, store };
  }

  it('off lets everything through', async () => {
    const { app } = await gatedApp('off');
    expect((await app.inject({ method: 'POST', url: '/act' })).statusCode).toBe(200);
  });

  it('report allows and logs one structured line without the grant', async () => {
    const { app } = await gatedApp('report');
    const info = vi.spyOn(app.log, 'info');
    expect((await app.inject({ method: 'POST', url: '/act' })).statusCode).toBe(200);
    const line = info.mock.calls.find((call) => (call[0] as { stepUp?: string })?.stepUp === 'report');
    expect(line?.[0]).toEqual({ stepUp: 'report', action: 'game.delete', uid: 'g:ada', auth: 'session' });
  });

  it('enforce refuses without a grant and consumes a good one', async () => {
    const { app, store } = await gatedApp('enforce');
    expect((await app.inject({ method: 'POST', url: '/act' })).statusCode).toBe(403);
    const headers = await stepUpHeader(store, 'g:ada', 'game.delete', 'sky');
    expect((await app.inject({ method: 'POST', url: '/act', headers })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/act', headers })).statusCode).toBe(403);
  });
});

describe('who may confirm', () => {
  const service = new StepUpService({ store: new InMemoryStore() });
  const request = (authMethod: string, oauthGrant: unknown = null) =>
    ({ authMethod, oauthGrant }) as Parameters<StepUpService['canIssue']>[0];

  it('only a session or the Studio app grant that no token approved', () => {
    expect(service.canIssue(request('session'))).toBe(true);
    expect(service.canIssue(request('token'))).toBe(false);
    expect(service.canIssue(request('oauth', { clientId: 'gamedev-studio-app', viaPat: false }))).toBe(true);
    expect(service.canIssue(request('oauth', { clientId: 'gamedev-studio-app', viaPat: true }))).toBe(false);
    expect(service.canIssue(request('oauth', { clientId: 'gamedev-cli', viaPat: false }))).toBe(false);
  });
});
