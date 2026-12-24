import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import type { EmailMessage } from '../notifications/mailer.js';
import { maskEmail } from './step-up-email-code.js';
import { stepUpRequester } from './step-up.js';
import { InMemoryStore } from './store.js';
import { SoftAuthenticator } from './passkey.harness.js';

const sessionSecret = 'dev-session-secret-change-me';
const session = (uid: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` });

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

async function setup(nowMs = Date.parse('2026-12-24T10:00:00.000Z')) {
  const clock = { nowMs };
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:ada', email: 'ada@example.pl', emailVerified: true, locale: 'pl' });
  await store.upsertUser({ uid: 'g:grace', email: 'grace@example.com', emailVerified: true });
  await store.ensureGameAccess('sky', 'g:ada', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const app = await buildApp({ store, sessionSecret, submissionRoutes: { submissionTokenSecret: 'dev-token-secret' } });
  apps.push(app);
  const sent: EmailMessage[] = [];
  app.stepUp!.codeSender = async (message) => void sent.push(message);
  (app.stepUp as unknown as { now: () => number }).now = () => clock.nowMs;
  return { app, store, sent, clock };
}

async function challenge(app: FastifyInstance, uid = 'g:ada', action = 'game.transfer', resource = 'sky') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/me/step-up/challenge',
    headers: session(uid),
    payload: { action, resource },
  });
  return res.json();
}

function send(app: FastifyInstance, challengeId: string, uid = 'g:ada') {
  return app.inject({
    method: 'POST',
    url: '/api/me/step-up/email-code',
    headers: session(uid),
    payload: { challengeId },
  });
}

function verify(app: FastifyInstance, challengeId: string, code: string, uid = 'g:ada') {
  return app.inject({
    method: 'POST',
    url: '/api/me/step-up/verify',
    headers: session(uid),
    payload: { challengeId, method: 'email_otp', proof: { code } },
  });
}

const codeIn = (message: EmailMessage) => /^(\d{6})$/m.exec(message.text)![1]!;

describe('email confirmation codes', () => {
  it('offers a code to the masked sign-in address and confirms with it', async () => {
    const { app, sent } = await setup();
    const c = await challenge(app);
    expect(c.methods).toContain('email_otp');
    expect(c.email).toBe('a***@e***.pl');
    const res = await send(app, c.challengeId);
    expect(res.statusCode).toBe(200);
    expect(res.json().sentTo).toBe('a***@e***.pl');
    expect(sent[0]!.to).toBe('ada@example.pl');
    expect(sent[0]!.subject).toBe('gamedev.pl: kod potwierdzenia');
    expect(sent[0]!.subject).not.toMatch(/\d/);
    expect(sent[0]!.text).toMatch(/przekazać grę „sky”/);
    expect(sent[0]!.html).not.toMatch(/<a /);
    const ok = await verify(app, c.challengeId, codeIn(sent[0]!));
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ action: 'game.transfer', resource: 'sky' });
  });

  it('refuses a wrong code, then a reused right one', async () => {
    const { app, sent } = await setup();
    const c = await challenge(app);
    await send(app, c.challengeId);
    const code = codeIn(sent[0]!);
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await verify(app, c.challengeId, wrong)).json()).toMatchObject({ reason: 'wrong_code' });
    expect((await verify(app, c.challengeId, code)).statusCode).toBe(200);
    expect((await verify(app, c.challengeId, code)).statusCode).toBe(400);
  });

  it('kills the challenge after five wrong tries', async () => {
    const { app, sent } = await setup();
    const c = await challenge(app);
    await send(app, c.challengeId);
    const code = codeIn(sent[0]!);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) expect((await verify(app, c.challengeId, wrong)).json().reason).toBe('wrong_code');
    expect((await verify(app, c.challengeId, wrong)).json().reason).toBe('too_many_attempts');
    expect((await verify(app, c.challengeId, code)).statusCode).toBe(400);
  });

  it('a right code still works at 9 minutes, also after a late resend', async () => {
    const { app, sent, clock } = await setup();
    const c = await challenge(app);
    await send(app, c.challengeId);
    clock.nowMs += 9 * 60 * 1000;
    expect((await verify(app, c.challengeId, codeIn(sent[0]!))).statusCode).toBe(200);

    const late = await challenge(app);
    clock.nowMs += 4 * 60 * 1000 + 50 * 1000;
    expect((await send(app, late.challengeId)).statusCode).toBe(200);
    clock.nowMs += 9 * 60 * 1000;
    expect((await verify(app, late.challengeId, codeIn(sent[1]!))).statusCode).toBe(200);
  });

  it('refuses an expired code', async () => {
    const { app, sent, clock } = await setup();
    const c = await challenge(app);
    await send(app, c.challengeId);
    clock.nowMs += 10 * 60 * 1000 + 1;
    expect((await verify(app, c.challengeId, codeIn(sent[0]!))).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('a code only works on the challenge it was sent for, and a new code replaces the old', async () => {
    const { app, sent } = await setup();
    const first = await challenge(app);
    const second = await challenge(app);
    await send(app, first.challengeId);
    await send(app, second.challengeId);
    expect((await verify(app, second.challengeId, codeIn(sent[0]!))).statusCode).toBe(401);
    await send(app, first.challengeId);
    const stale = codeIn(sent[0]!);
    const fresh = codeIn(sent[2]!);
    if (stale !== fresh) expect((await verify(app, first.challengeId, stale)).statusCode).toBe(401);
    expect((await verify(app, first.challengeId, fresh)).statusCode).toBe(200);
  });

  it('a code survives session renewal', async () => {
    const { app, sent } = await setup();
    const c = await challenge(app);
    await send(app, c.challengeId);
    const renewed = { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken('g:ada', sessionSecret, 7200)}` };
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/step-up/verify',
      headers: renewed,
      payload: { challengeId: c.challengeId, method: 'email_otp', proof: { code: codeIn(sent[0]!) } },
    });
    expect(res.statusCode).toBe(200);
  });

  it('tells browser, app and token logins apart, but not cookie renewals', () => {
    const asked = (authMethod: string, grantId?: string, sessionTokenId?: string) =>
      stepUpRequester({ authMethod, oauthGrant: grantId ? { grantId } : null, sessionTokenId } as never);
    expect(asked('session')).toBe(asked('session'));
    expect(asked('session')).not.toBe(asked('oauth', 'grant-1'));
    expect(asked('oauth', 'grant-1')).not.toBe(asked('oauth', 'grant-2'));
    expect(asked('session')).not.toBe(asked('token', undefined, 'tid-1'));
  });

  it("refuses another account's challenge", async () => {
    const { app } = await setup();
    const c = await challenge(app);
    expect((await send(app, c.challengeId, 'g:grace')).statusCode).toBe(400);
  });

  it('limits sends to three an hour per account', async () => {
    const { app, clock } = await setup();
    const codes: number[] = [];
    for (let i = 0; i < 4; i += 1) codes.push((await send(app, (await challenge(app)).challengeId)).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
    clock.nowMs += 60 * 60 * 1000 + 1;
    expect((await send(app, (await challenge(app)).challengeId)).statusCode).toBe(200);
  });

  it('is not offered with a passkey enrolled, nor for passkey changes', async () => {
    const { app, store } = await setup();
    expect((await challenge(app, 'g:ada', 'passkey.add', 'account')).methods).not.toContain('email_otp');
    expect((await challenge(app, 'g:ada', 'passkey.remove', 'x')).methods).not.toContain('email_otp');
    const device = new SoftAuthenticator();
    await store.stepUp.passkeys.add({
      id: device.credentialId,
      uid: 'g:ada',
      publicKey: 'x',
      counter: 0,
      transports: [],
      name: 'Mac',
      createdAt: '2026-12-24T00:00:00.000Z',
    });
    const c = await challenge(app);
    expect(c.methods).toEqual(['passkey', 'google']);
    expect((await send(app, c.challengeId)).statusCode).toBe(400);
  });

  it('is not offered when no mailer can deliver codes', async () => {
    const { app } = await setup();
    app.stepUp!.codeSender = undefined;
    const c = await challenge(app);
    expect(c.methods).not.toContain('email_otp');
    expect((await send(app, c.challengeId)).json()).toMatchObject({ error: 'method_unavailable' });
  });

  it('masks addresses', () => {
    expect(maskEmail('grzegorz@test.pl')).toBe('g***@t***.pl');
  });
});
