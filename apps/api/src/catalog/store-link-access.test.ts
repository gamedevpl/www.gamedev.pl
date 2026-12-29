import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { mintAccessTokenFor } from '../platform/access-token-service.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { GAMEDEV_STUDIO_APP_CLIENT_ID } from '../platform/oauth-first-party.js';
import {
  buildOAuthApp,
  enableCliSurface,
  mintCreatorTokens,
  SESSION_SECRET,
  sessionCookie,
} from '../platform/oauth-cli-test-app.js';
import { stepUpHeader } from '../platform/step-up.harness.js';
import { studioAppRedirectUri } from '../platform/studio-app-links.js';
import { InMemoryStore } from '../platform/store.js';

const AT = '2026-08-01T00:00:00.000Z';
const SLUG = 'neon-courier';
const STEAM = 'https://store.steampowered.com/app/1234/';
const OTHER = 'https://store.steampowered.com/app/5678/';

describe('store listings and campaign links from the Studio app', () => {
  let app: FastifyInstance | undefined;
  let restoreCli: (() => void) | undefined;
  afterEach(async () => {
    restoreCli?.();
    restoreCli = undefined;
    if (app) await app.close();
    app = undefined;
  });

  async function setup(): Promise<InMemoryStore> {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:owner', email: 'owner@example.com' });
    await store.claimHandle('g:owner', 'nightshift', AT);
    await store.createSubmission(7, 'g:owner', 'Neon Courier');
    await store.setSubmissionSlug(7, SLUG);
    await store.setLandingPage(SLUG, true, 'g:operator');
    app = await buildOAuthApp(store);
    return store;
  }

  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  const appToken = async (cookie?: string) =>
    (
      await mintCreatorTokens(app!, {
        uid: 'g:owner',
        clientId: GAMEDEV_STUDIO_APP_CLIENT_ID,
        redirectUri: studioAppRedirectUri(),
        ...(cookie ? { cookie } : {}),
      })
    ).access_token;

  const putStore = (headers: Record<string, string>, body: object) =>
    app!.inject({
      method: 'PUT',
      url: `/api/games/${SLUG}/landing/stores`,
      headers,
      payload: { store: 'steam', revision: 0, mode: 'upcoming', url: null, ...body },
    });
  const putCampaign = (headers: Record<string, string>) =>
    app!.inject({
      method: 'PUT',
      url: `/api/games/${SLUG}/landing/campaigns`,
      headers,
      payload: { action: 'add', tags: ['launch'] },
    });
  const canManage = async (headers: Record<string, string>) =>
    (await app!.inject({ method: 'GET', url: `/api/games/${SLUG}/landing/status`, headers })).json().canManageStores;

  it('lets the app manage the stores, like the browser', async () => {
    await setup();
    const token = await appToken();
    expect(await canManage(bearer(token))).toBe(true);
    expect(await canManage({ cookie: sessionCookie('g:owner') })).toBe(true);
    // No address: no confirmation needed.
    expect((await putStore(bearer(token), {})).statusCode).toBe(200);
    expect((await putCampaign(bearer(token))).statusCode).not.toBe(403);
  });

  it('refuses personal access tokens, the app signed in through one, and other OAuth clients', async () => {
    const store = await setup();
    const pat = await mintAccessTokenFor(store, { uid: 'g:owner', name: 'bot', createdByUid: 'g:owner' });
    const patCookie = `${SESSION_COOKIE_NAME}=${mintSessionToken('g:owner', SESSION_SECRET, undefined, undefined, 'token', pat.record.tokenId)}`;
    const viaPat = await appToken(patCookie);
    restoreCli = enableCliSurface();
    const cli = (await mintCreatorTokens(app!, { uid: 'g:owner' })).access_token;

    for (const headers of [bearer(pat.token), { cookie: patCookie }, bearer(viaPat), bearer(cli)]) {
      expect(await canManage(headers)).toBe(false);
      expect((await putStore(headers, {})).statusCode).toBe(403);
      expect((await putStore(headers, { url: STEAM })).statusCode).toBe(403);
      expect((await putCampaign(headers)).statusCode).toBe(403);
    }
    expect(await store.releaseAlerts.history(`${SLUG}.steam`)).toEqual([]);
  });

  it('asks the app for a fresh sign-in before a new store address, never the browser', async () => {
    const store = await setup();
    const token = await appToken();
    const asked = await putStore(bearer(token), { url: STEAM });
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ error: 'step_up_required', action: 'game.store_link', resource: SLUG });
    expect(await store.releaseAlerts.history(`${SLUG}.steam`)).toEqual([]);

    // A confirmation for another game does not count.
    const elsewhere = await stepUpHeader(store, 'g:owner', 'game.store_link', 'other-game');
    expect((await putStore({ ...bearer(token), ...elsewhere }, { url: STEAM })).statusCode).toBe(403);

    const confirmed = await stepUpHeader(store, 'g:owner', 'game.store_link', SLUG);
    const res = await putStore({ ...bearer(token), ...confirmed }, { url: STEAM });
    expect(res.statusCode).toBe(200);
    // Still only a proposal: the operator approves it, exactly as for a change from the web.
    expect(res.json()).toEqual({
      mode: 'upcoming',
      revision: 1,
      url: null,
      proposal: { mode: 'upcoming', url: STEAM },
    });
    expect(await store.releaseAlerts.published(SLUG)).toEqual({ markets: ['steam'] });
    const [event] = await store.releaseAlerts.history(`${SLUG}.steam`);
    expect(event).toMatchObject({ action: 'edit', by: 'g:owner', via: 'app' });
    // The confirmation is used up.
    expect((await putStore({ ...bearer(token), ...confirmed }, { url: OTHER, revision: 1 })).statusCode).toBe(403);

    // The browser keeps working as today, and its entries carry no `via`.
    const web = await putStore({ cookie: sessionCookie('g:owner') }, { url: OTHER, revision: 1 });
    expect(web.statusCode).toBe(200);
    expect((await store.releaseAlerts.history(`${SLUG}.steam`))[0]).not.toHaveProperty('via');
  });

  it('treats "available" with an address the operator never approved as a new address', async () => {
    const store = await setup();
    const token = await appToken();
    expect((await putStore(bearer(token), { mode: 'available', url: STEAM })).statusCode).toBe(403);
    // Once the operator approved the address, the app may use it without confirming again.
    await store.releaseAlerts.updateListing(`${SLUG}.steam`, {
      action: 'edit',
      by: 'g:owner',
      at: Date.now(),
      revision: 0,
      mode: 'upcoming',
      url: STEAM,
    });
    await store.releaseAlerts.updateListing(`${SLUG}.steam`, {
      action: 'approve',
      by: 'g:operator',
      at: Date.now(),
      revision: 1,
      mode: 'upcoming',
      url: STEAM,
      productId: '1234',
    });
    expect((await store.releaseAlerts.listing(`${SLUG}.steam`)).url).toBe(STEAM);
    const res = await putStore(bearer(token), { mode: 'available', url: STEAM, revision: 2 });
    expect(res.statusCode).toBe(200);
    // Going live is still the operator's approval.
    expect(res.json()).toMatchObject({ mode: 'upcoming', url: STEAM, proposal: { mode: 'available', url: STEAM } });
    // Hiding needs no confirmation.
    expect((await putStore(bearer(token), { mode: 'hidden', revision: 3 })).statusCode).toBe(200);
  });
});
