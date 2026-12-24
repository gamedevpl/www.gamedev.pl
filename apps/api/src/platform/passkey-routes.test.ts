import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { SoftAuthenticator } from './passkey.harness.js';
import { stepUpHeader } from './step-up.harness.js';
import { InMemoryStore } from './store.js';

const sessionSecret = 'dev-session-secret-change-me';
const cookie = (uid: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` });

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

async function setup() {
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:ada', email: 'ada@example.com' });
  await store.upsertUser({ uid: 'g:grace' });
  await store.ensureGameAccess('sky', 'g:ada', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const app = await buildApp({ store, sessionSecret, submissionRoutes: { submissionTokenSecret: 'dev-token-secret' } });
  apps.push(app);
  return { app, store };
}

async function register(app: FastifyInstance, store: InMemoryStore, device: SoftAuthenticator, uid = 'g:ada') {
  const grant = await stepUpHeader(store, uid, 'passkey.add', 'account');
  const options = await app.inject({
    method: 'POST',
    url: '/api/me/passkeys/register/options',
    headers: { ...cookie(uid), ...grant },
  });
  expect(options.statusCode).toBe(200);
  const { challengeId, options: creation } = options.json();
  expect(creation.rp.id).toBe('localhost');
  return app.inject({
    method: 'POST',
    url: '/api/me/passkeys/register/verify',
    headers: { ...cookie(uid), ...grant },
    payload: { challengeId, credential: device.register(creation.challenge), name: 'Laptop' },
  });
}

async function passkeyGrant(app: FastifyInstance, device: SoftAuthenticator, origin?: string) {
  const challenge = await app.inject({
    method: 'POST',
    url: '/api/me/step-up/challenge',
    headers: cookie('g:ada'),
    payload: { action: 'game.transfer', resource: 'sky' },
  });
  const body = challenge.json();
  expect(body.methods).toContain('passkey');
  expect(body.webauthn.allowCredentials[0].id).toBe(device.credentialId);
  return app.inject({
    method: 'POST',
    url: '/api/me/step-up/verify',
    headers: cookie('g:ada'),
    payload: {
      challengeId: body.challengeId,
      method: 'passkey',
      proof: { credential: device.assert(body.webauthn.challenge, { origin }) },
    },
  });
}

describe('passkeys', () => {
  it('adding a passkey always needs a fresh confirmation', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/passkeys/register/options',
      headers: cookie('g:ada'),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'step_up_required', action: 'passkey.add', resource: 'account' });
  });

  it('registers, lists, and then confirms a step-up with the passkey', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    const added = await register(app, store, device);
    expect(added.statusCode).toBe(200);
    expect(added.json().passkey).toMatchObject({ id: device.credentialId, name: 'Laptop' });

    const list = await app.inject({ method: 'GET', url: '/api/me/passkeys', headers: cookie('g:ada') });
    expect(list.json().passkeys).toHaveLength(1);

    const verified = await passkeyGrant(app, device);
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ action: 'game.transfer', resource: 'sky' });
    expect((await store.listNotifications('g:ada')).map((n) => n.type)).toContain('security.passkey_added');
  });

  it('refuses an assertion from another origin', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    await register(app, store, device);
    const res = await passkeyGrant(app, device, 'https://evil.example');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'step_up_failed', reason: 'invalid_credential' });
  });

  it('refuses a replayed signature counter', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    await register(app, store, device);
    expect((await passkeyGrant(app, device)).statusCode).toBe(200);
    device.counter = 0;
    const res = await passkeyGrant(app, device);
    expect(res.statusCode).toBe(401);
  });

  it("refuses another account's passkey", async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    await register(app, store, device, 'g:grace');
    const challenge = await app.inject({
      method: 'POST',
      url: '/api/me/step-up/challenge',
      headers: cookie('g:ada'),
      payload: { action: 'game.transfer', resource: 'sky' },
    });
    expect(challenge.json().methods).not.toContain('passkey');
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/step-up/verify',
      headers: cookie('g:ada'),
      payload: {
        challengeId: challenge.json().challengeId,
        method: 'passkey',
        proof: { credential: device.assert('x') },
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('removing a passkey needs a grant bound to that passkey', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    await register(app, store, device);
    const url = `/api/me/passkeys/${device.credentialId}`;
    expect((await app.inject({ method: 'DELETE', url, headers: cookie('g:ada') })).statusCode).toBe(403);
    const wrong = await stepUpHeader(store, 'g:ada', 'passkey.remove', 'other');
    expect((await app.inject({ method: 'DELETE', url, headers: { ...cookie('g:ada'), ...wrong } })).statusCode).toBe(
      403,
    );
    const grant = await stepUpHeader(store, 'g:ada', 'passkey.remove', device.credentialId);
    expect((await app.inject({ method: 'DELETE', url, headers: { ...cookie('g:ada'), ...grant } })).statusCode).toBe(
      204,
    );
    expect(await store.stepUp.passkeys.list('g:ada')).toEqual([]);
  });

  it('refuses a credential id too long to remove later', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    // 120 bytes is 160 base64url characters, over the 128 limit.
    (device as unknown as { id: Buffer }).id = randomBytes(120);
    const res = await register(app, store, device);
    expect(res.json()).toMatchObject({ error: 'passkey_unsupported' });
    expect(await store.stepUp.passkeys.list('g:ada')).toEqual([]);
  });

  it('the store caps passkeys per account and erase removes them all', async () => {
    const { store } = await setup();
    const row = (i: number) => ({
      id: `key-${i}`,
      uid: 'g:ada',
      publicKey: 'x',
      counter: 0,
      transports: [],
      name: 'Key',
      createdAt: '2026-12-24T00:00:00.000Z',
    });
    for (let i = 0; i < 10; i += 1) expect(await store.stepUp.passkeys.add(row(i))).toBe('added');
    expect(await store.stepUp.passkeys.add(row(10))).toBe('full');
    expect(await store.stepUp.passkeys.add({ ...row(0), uid: 'g:grace' })).toBe('exists');
    await store.stepUp.passkeys.erase('g:ada');
    expect(await store.stepUp.passkeys.list('g:ada')).toEqual([]);
  });

  it('a registration challenge works once', async () => {
    const { app, store } = await setup();
    const device = new SoftAuthenticator();
    const grant = await stepUpHeader(store, 'g:ada', 'passkey.add', 'account');
    const options = await app.inject({
      method: 'POST',
      url: '/api/me/passkeys/register/options',
      headers: { ...cookie('g:ada'), ...grant },
    });
    const { challengeId, options: creation } = options.json();
    const payload = { challengeId, credential: device.register(creation.challenge) };
    const headers = { ...cookie('g:ada'), ...grant };
    const url = '/api/me/passkeys/register/verify';
    expect((await app.inject({ method: 'POST', url, headers, payload })).statusCode).toBe(200);
    // The grant is spent too; retries need fresh ones.
    expect((await app.inject({ method: 'POST', url, headers, payload })).statusCode).toBe(403);
    const again = { ...cookie('g:ada'), ...(await stepUpHeader(store, 'g:ada', 'passkey.add', 'account')) };
    expect((await app.inject({ method: 'POST', url, headers: again, payload })).statusCode).toBe(400);
  });
});
