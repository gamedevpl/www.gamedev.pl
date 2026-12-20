import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mintAccessTokenFor } from './access-token-service.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { consentToken } from './oauth-as.js';
import {
  GAMEDEV_CLI_CLIENT_ID,
  GAMEDEV_STUDIO_APP_CLIENT_ID,
  GAMEDEV_STUDIO_APP_REDIRECT_URI,
} from './oauth-first-party.js';
import { pkceChallengeS256 } from './oauth-pkce.js';
import { buildOAuthApp, CLI_VERIFIER, mintCreatorTokens, SESSION_SECRET, sessionCookie } from './oauth-cli-test-app.js';
import { InMemoryStore } from './store.js';

describe('OAuth for the Studio mobile app', () => {
  let app: FastifyInstance | undefined;
  let prevCli: string | undefined;

  beforeEach(() => {
    prevCli = process.env.CLI_SURFACE;
    delete process.env.CLI_SURFACE;
  });

  afterEach(async () => {
    if (prevCli === undefined) delete process.env.CLI_SURFACE;
    else process.env.CLI_SURFACE = prevCli;
    if (app) await app.close();
    app = undefined;
  });

  async function signedIn(): Promise<InMemoryStore> {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:maker', email: 'maker@example.com' });
    app = await buildOAuthApp(store);
    return store;
  }

  function appTokens(extra: { redirectUri?: string } = {}) {
    return mintCreatorTokens(app!, {
      uid: 'g:maker',
      clientId: GAMEDEV_STUDIO_APP_CLIENT_ID,
      redirectUri: extra.redirectUri ?? GAMEDEV_STUDIO_APP_REDIRECT_URI,
    });
  }

  it('grants the app a creator token with the CLI surface off, and the token reaches the API', async () => {
    await signedIn();
    const tokens = await appTokens();
    expect(tokens.scope).toBe('creator');
    expect(tokens.refresh_token).toBeTruthy();

    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    expect((await app!.inject({ method: 'GET', url: '/api/me/profile', headers: bearer })).statusCode).toBe(200);
    const mine = await app!.inject({ method: 'GET', url: '/api/submissions/mine', headers: bearer });
    expect(mine.statusCode).toBe(200);
  });

  it('keeps the creator scope closed to the CLI while the surface is off', async () => {
    await signedIn();
    const res = await app!.inject({
      method: 'GET',
      url:
        `/oauth/authorize?response_type=code&client_id=${GAMEDEV_CLI_CLIENT_ID}` +
        `&redirect_uri=${encodeURIComponent('http://127.0.0.1:43721/callback')}` +
        `&scope=creator&code_challenge=abc&code_challenge_method=S256`,
      headers: { cookie: sessionCookie('g:maker') },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_scope' });
  });

  it('accepts only the registered app redirect', async () => {
    await signedIn();
    for (const redirect of [
      'gamedevstudio://oauth/callback',
      'pl.gamedev.studio:/elsewhere',
      'https://evil.example/cb',
    ]) {
      const res = await app!.inject({
        method: 'GET',
        url:
          `/oauth/authorize?response_type=code&client_id=${GAMEDEV_STUDIO_APP_CLIENT_ID}` +
          `&redirect_uri=${encodeURIComponent(redirect)}&scope=creator&code_challenge=abc&code_challenge_method=S256`,
        headers: { cookie: sessionCookie('g:maker') },
      });
      expect(res.statusCode, redirect).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_redirect_uri' });
    }
  });

  it('sends a visitor without a session to sign in first, where the beta check lives', async () => {
    await signedIn();
    const res = await app!.inject({
      method: 'GET',
      url:
        `/oauth/authorize?response_type=code&client_id=${GAMEDEV_STUDIO_APP_CLIENT_ID}` +
        `&redirect_uri=${encodeURIComponent(GAMEDEV_STUDIO_APP_REDIRECT_URI)}` +
        `&scope=creator&code_challenge=abc&code_challenge_method=S256`,
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain('/studio?oauth_return=');
  });

  it('a uid with no account cannot approve, so no token exists for someone the beta turned away', async () => {
    await signedIn();
    const challenge = pkceChallengeS256(CLI_VERIFIER);
    const res = await app!.inject({
      method: 'POST',
      url: '/oauth/authorize',
      headers: { cookie: sessionCookie('g:waitlisted'), 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        response_type: 'code',
        client_id: GAMEDEV_STUDIO_APP_CLIENT_ID,
        redirect_uri: GAMEDEV_STUDIO_APP_REDIRECT_URI,
        scope: 'creator',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        action: 'approve',
        consent_token: consentToken({
          uid: 'g:waitlisted',
          clientId: GAMEDEV_STUDIO_APP_CLIENT_ID,
          codeChallenge: challenge,
          secret: SESSION_SECRET,
        }),
      }).toString(),
    });
    expect(res.statusCode).toBe(401);
  });

  it('names the app in the connected-clients list', async () => {
    await signedIn();
    await appTokens();
    const grants = await app!.inject({
      method: 'GET',
      url: '/api/me/oauth-grants',
      headers: { cookie: sessionCookie('g:maker') },
    });
    expect(grants.json()).toEqual([
      expect.objectContaining({ clientId: GAMEDEV_STUDIO_APP_CLIENT_ID, clientLabel: 'Gamedev.pl Studio app' }),
    ]);
  });

  it('lets the app delete the account with its own token, and the token dies with it', async () => {
    const store = await signedIn();
    const tokens = await appTokens();
    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    const res = await app!.inject({
      method: 'DELETE',
      url: '/api/me/account',
      headers: bearer,
      payload: { confirmation: 'DELETE' },
    });
    expect(res.statusCode).toBe(202);
    expect((await store.getUser('g:maker'))?.deletionScheduledFor).toBeTruthy();
    expect((await app!.inject({ method: 'GET', url: '/api/me/profile', headers: bearer })).statusCode).toBe(401);
  });

  it('refuses deletion to an app grant approved through a PAT-derived session', async () => {
    const store = await signedIn();
    const pat = await mintAccessTokenFor(store, {
      uid: 'g:maker',
      name: 'bot',
      createdByUid: 'g:boss',
      expiresInDays: 30,
    });
    const patCookie = `${SESSION_COOKIE_NAME}=${mintSessionToken('g:maker', SESSION_SECRET, undefined, undefined, 'token', pat.record.tokenId)}`;
    const tokens = await mintCreatorTokens(app!, {
      uid: 'g:maker',
      clientId: GAMEDEV_STUDIO_APP_CLIENT_ID,
      redirectUri: GAMEDEV_STUDIO_APP_REDIRECT_URI,
      cookie: patCookie,
    });
    expect(tokens.access_token).toBeTruthy();
    const res = await app!.inject({
      method: 'DELETE',
      url: '/api/me/account',
      headers: { authorization: `Bearer ${tokens.access_token}` },
      payload: { confirmation: 'DELETE' },
    });
    expect(res.statusCode).toBe(404);
    expect((await store.getUser('g:maker'))?.deletionScheduledFor).toBeFalsy();
  });

  it('tells the person on the consent screen that the app can delete the account', async () => {
    await signedIn();
    const page = await app!.inject({
      method: 'GET',
      url:
        `/oauth/authorize?response_type=code&client_id=${GAMEDEV_STUDIO_APP_CLIENT_ID}` +
        `&redirect_uri=${encodeURIComponent(GAMEDEV_STUDIO_APP_REDIRECT_URI)}` +
        `&scope=creator&code_challenge=abc&code_challenge_method=S256`,
      headers: { cookie: sessionCookie('g:maker') },
    });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Delete your account when you confirm it in the app');
    expect(page.body).not.toMatch(/<li>Delete your account<\/li>/);
  });
});
