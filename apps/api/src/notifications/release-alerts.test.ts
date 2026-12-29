import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreRelease } from '@gamedevpl/contract';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { FirestoreStore, InMemoryStore } from '../platform/store.js';
import { fakeFirestore } from '../store/fake-firestore.js';
import { deliverStoreReleases } from './release-delivery.js';
import { enableStores, slug } from './release-listings.fixture.js';
import { NoopPusher } from './pusher.js';

const secret = 'test-release-secret';
const market = 'steam';
const key = 'sample-game.steam';
const release: StoreRelease & { url: string } = {
  slug,
  title: 'Sample Game',
  store: market,
  url: 'https://store.steampowered.com/app/1234',
};
const launch = { url: release.url, startedAt: 1800000000000, startedBy: 'g:operator', audience: 1 };
async function publishLink(store: InMemoryStore | FirestoreStore) {
  expect(
    await store.releaseAlerts.updateListing(key, {
      action: 'approve',
      mode: 'available',
      url: launch.url,
      by: 'g:operator',
      at: launch.startedAt,
      revision: 1,
      productId: '1234',
    }),
  ).toMatchObject({ revision: 2 });
}
const push = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/browser',
  keys: { auth: 'a'.repeat(22), p256dh: 'B'.repeat(87) },
};
const email = 'visitor@example.com';
const google = { provider: 'google', idToken: 'known' };
const apple = { provider: 'apple', idToken: 'apple' };
const url = '/api/auth/release-alert';
const contact = { locale: 'pl' as const, email, push };
const now = 1800000000000;
const apps: Array<{ close: () => Promise<void> }> = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (apps.length) await apps.pop()!.close();
});

async function fixture() {
  const store = new InMemoryStore();
  await enableStores(store, now);
  await store.setLandingPage(slug, true, 'g:owner');
  vi.stubEnv('VAPID_PUBLIC_KEY', 'test-key');
  vi.stubEnv('VAPID_PRIVATE_KEY', 'test-private');
  const app = await buildApp({
    store,
    sessionSecret: secret,
    betaAllowedUids: 'g:owner',
    publicPlaySlugs: slug,
    googleAuthVerifier: {
      async verifyIdToken(token) {
        if (token === 'bad') throw Error('invalid');
        return { sub: token, email, emailVerified: token !== 'unverified' };
      },
    },
    appleAuthVerifier: {
      async verifyIdToken() {
        return { sub: 'relay', email: 'visitor@privaterelay.appleid.com', emailVerified: true, isPrivateEmail: true };
      },
    },
    gamePageRoutes: { readPublishedLanding: async () => '<!doctype html><html><body>ok</body></html>' },
  });
  apps.push(app);
  const post = (data: Record<string, unknown>, cookie?: string) =>
    app.inject({
      method: 'POST',
      url,
      headers: cookie ? { cookie } : {},
      payload: { slug, store: market, locale: 'pl', action: 'subscribe', email: true, ...data },
    });
  return { app, post, store };
}

describe('landing release alerts across the beta wall', () => {
  it('verifies a guest without creating an account, joining the waitlist or unlocking any other route', async () => {
    const { app, store, post } = await fixture();
    const login = await app.inject({ method: 'POST', url: '/api/auth/google', payload: { idToken: google.idToken } });
    expect(login.statusCode).toBe(403);
    const response = await post({ proof: google, push });
    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.json()).toEqual({ saved: true, email: true, push: true });
    expect(await store.getUser('g:known')).toBeNull();
    expect(await store.getWaitlistEntry('g:known')).toBeNull();
    expect((await app.inject({ url: '/api/push/config' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/games/sample-game/landing/status' })).statusCode).toBe(401);
    await post({ proof: google });
    expect(await store.releaseAlerts.count(key)).toBe(1);
    const status = await post({ proof: google, action: 'status' });
    expect(status.json()).toEqual({ saved: true, canEmail: true, vapidKey: 'test-key' });
    expect(status.body).not.toContain(email);
    expect((await post({ proof: google, store: 'epic', action: 'status' })).json().saved).toBe(false);
    expect((await post({ proof: apple, action: 'cancel' })).statusCode).toBe(200);
    expect(await store.releaseAlerts.count(key)).toBe(1);
    expect((await post({ proof: google, action: 'cancel' })).statusCode).toBe(200);
    expect(await store.releaseAlerts.count(key)).toBe(0);
  });
  it('restores only the signed-in visitor’s pending stores without contact details', async () => {
    const { app, store, post } = await fixture();
    const path = '/api/me/games/sample-game/release-alerts';
    await store.upsertUser({ uid: 'g:owner', email: 'owner@example.com', emailVerified: true });
    const headers = { cookie: SESSION_COOKIE_NAME + '=' + mintSessionToken('g:owner', secret) };
    const read = () => app.inject({ url: path, headers });
    expect((await app.inject({ url: path })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/me/games/unlisted/release-alerts', headers })).statusCode).toBe(404);
    await post({ store: 'epic', proof: google });
    expect((await read()).json()).toEqual({ saved: [] });
    await post({ store: 'appStore' }, headers.cookie);
    await post({}, headers.cookie);
    const response = await read();
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.json()).toEqual({ saved: ['appStore', 'steam'] });
    await publishLink(store);
    await store.releaseAlerts.launch(key, launch, 2);
    expect((await read()).json()).toEqual({ saved: ['appStore'] });
    await post({ store: 'appStore', action: 'cancel' }, headers.cookie);
    expect((await read()).json()).toEqual({ saved: [] });
  });
  it('covers every upcoming store with one choice and leaves closed stores out', async () => {
    const { post, store } = await fixture();
    const all = (data: Record<string, unknown>) => post({ store: 'all', proof: google, ...data });
    const count = (name: string) => store.releaseAlerts.count(slug + '.' + name);
    await post({ proof: google, store: 'epic' });
    expect((await all({ action: 'status' })).json()).toMatchObject({ saved: false, stores: ['epic'], canEmail: true });
    await publishLink(store);
    expect((await all({})).json()).toEqual({
      saved: true,
      stores: ['appStore', 'googlePlay', 'tiktok', 'epic'],
      email: true,
      push: false,
    });
    expect(await Promise.all(['appStore', 'googlePlay', 'tiktok', 'steam', 'epic'].map(count))).toEqual([
      1, 1, 1, 0, 1,
    ]);
    expect((await all({ action: 'status' })).json()).toMatchObject({ saved: true });
    await post({ proof: google, store: 'epic', action: 'cancel' });
    expect((await all({ action: 'status' })).json()).toMatchObject({
      saved: false,
      stores: ['appStore', 'googlePlay', 'tiktok'],
    });
    expect((await all({ action: 'cancel' })).json()).toEqual({ saved: false, stores: [] });
    expect(await Promise.all(['appStore', 'googlePlay', 'tiktok', 'epic'].map(count))).toEqual([0, 0, 0, 0]);
    expect((await all({ slug: 'not-listed' })).statusCode).toBe(404);
    expect((await post({ store: 'all' })).statusCode).toBe(401);
  });
  it('accepts verified Apple relay mail and sessions, and permits owner-only counts', async () => {
    const { post, store, app } = await fixture();
    expect((await post({ proof: apple })).statusCode).toBe(200);
    expect((await store.releaseAlerts.due(key, now, 1))[0]?.email).toBe('visitor@privaterelay.appleid.com');
    await store.upsertUser({ uid: 'g:owner', email: 'owner@example.com', emailVerified: true });
    const cookie = SESSION_COOKIE_NAME + '=' + mintSessionToken('g:owner', secret);
    expect((await post({}, cookie)).statusCode).toBe(200);
    expect(await store.releaseAlerts.count(key)).toBe(2);
    const path = '/api/games/sample-game/landing/status';
    expect((await app.inject({ url: path, headers: { cookie } })).statusCode).toBe(404);
    await store.createSubmission(7, 'g:owner', 'Sample Game');
    await store.setSubmissionSlug(7, slug);
    const report = await app.inject({ url: path, headers: { cookie } });
    expect(report.statusCode).toBe(200);
    expect(report.json().releaseCounts).toEqual({ appStore: 0, googlePlay: 0, tiktok: 0, steam: 2, epic: 0 });
    expect(report.body).not.toContain('@');
  });
  it('closes signups and exposes just the product URL after a launch', async () => {
    const { store, post } = await fixture();
    expect((await post({ proof: google })).statusCode).toBe(200);
    await publishLink(store);
    expect(await store.releaseAlerts.hasLaunched(key)).toBe(false);
    expect((await post({ proof: google, action: 'status' })).json()).toMatchObject({ saved: true, closed: true });
    expect((await post({ proof: apple })).statusCode).toBe(404);
    expect((await store.releaseAlerts.published(slug)).awaitingRelease).toEqual(['steam']);
    expect(await store.releaseAlerts.launch(key, launch, 2)).toBe(true);
    expect((await post({ proof: apple })).statusCode).toBe(404);
    expect(await store.releaseAlerts.links(slug)).toEqual({ steam: release.url });
    expect((await post({ proof: google, action: 'cancel' })).statusCode).toBe(200);
    expect(await store.releaseAlerts.count(key)).toBe(0);
  });
  it('requires verified session email without blocking push or cancellation', async () => {
    const { app, post, store } = await fixture();
    const cookie = SESSION_COOKIE_NAME + '=' + mintSessionToken('g:owner', secret);
    await store.upsertUser({ uid: 'g:owner', email });
    expect((await post({}, cookie)).statusCode).toBe(400);
    expect((await post({ action: 'status' }, cookie)).json()).toMatchObject({ verifyEmail: true, canEmail: false });
    expect((await post({ email: false, push }, cookie)).statusCode).toBe(200);
    expect((await post({ action: 'cancel' }, cookie)).statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/google', payload: { idToken: 'owner' } })).statusCode,
    ).toBe(200);
    expect((await post({}, cookie)).statusCode).toBe(200);
    await store.upsertUser({ uid: 'g:owner', email: 'changed@example.test' });
    expect((await post({ action: 'status' }, cookie)).json().canEmail).toBe(false);
  });
  it('rejects unknown markets, unverified emails, unsigned requests and arbitrary push destinations', async () => {
    const { post, store } = await fixture();
    expect((await post({})).statusCode).toBe(401);
    expect((await post({ proof: { ...google, idToken: 'bad' } })).statusCode).toBe(401);
    expect((await post({ proof: { ...google, idToken: 'unverified' } })).statusCode).toBe(400);
    expect((await post({ proof: google, store: 'other' })).statusCode).toBe(404);
    expect(
      (await post({ proof: google, push: { ...push, keys: { auth: 'invalid', p256dh: 'invalid' } } })).statusCode,
    ).toBe(400);
    expect((await post({ proof: google, email: false })).statusCode).toBe(400);
    expect((await post({ proof: google, slug: 'not-listed' })).statusCode).toBe(404);
    expect((await post({ proof: google, slug: 'missing-game', store: 'appStore' })).statusCode).toBe(404);
    expect((await post({ proof: google, email: 'other@example.com' })).statusCode).toBe(400);
    expect((await post({ proof: google, push: { ...push, endpoint: 'https://example.com/no' } })).statusCode).toBe(400);
    expect(await store.releaseAlerts.count(key)).toBe(0);
  });
});

describe.each([
  ['memory', () => new InMemoryStore()],
  ['firestore', () => new FirestoreStore(fakeFirestore().db)],
] as const)('%s one-shot delivery', (_, create) => {
  it('opens signups only for stores explicitly enabled for this game', async () => {
    const store = create();
    const alerts = store.releaseAlerts;
    expect(await alerts.targets()).toEqual([]);
    expect(await alerts.published(slug)).toEqual({});
    expect(await alerts.save(key, 'g:visitor', contact, now)).toBeNull();
    await enableStores(store, now, [market]);
    expect(await alerts.targets()).toEqual([{ slug, title: release.title, store: market }]);
    expect(await alerts.published(slug)).toEqual({ markets: [market] });
    expect(await alerts.published('another-game')).toEqual({});
    expect(await alerts.save(slug + '.epic', 'g:visitor', contact, now)).toBeNull();
  });
  it('reviews product IDs, keeps drafts private and expires pending signups', async () => {
    const store = create(),
      alerts = store.releaseAlerts;
    const link = launch.url;
    const edit = { by: 'g:owner', revision: 0, at: now, action: 'edit' as const, mode: 'upcoming' as const, url: link };
    expect(await alerts.updateListing(key, edit)).toMatchObject({ revision: 1, url: null });
    expect((await alerts.published('sample-game')).wishlistUrls).toBeUndefined();
    const review = { ...edit, by: 'g:operator', revision: 1, action: 'approve' as const, productId: '1234' };
    expect(await alerts.updateListing(key, { ...review, productId: '4321' })).toBeNull();
    expect(await alerts.updateListing(key, review)).toMatchObject({ revision: 2, url: link });
    expect((await alerts.published('sample-game')).wishlistUrls?.steam).toBe(link);
    expect(await alerts.launch(key, launch, 2)).toBe(false);
    await alerts.save(key, 'g:owner', contact, now);
    const hide = { ...edit, mode: 'hidden' as const, revision: 2, url: null };
    expect(await alerts.updateListing(key, hide)).toBeNull();
    await deliverStoreReleases({ store, now: () => now + 365 * 86400_000 });
    expect(await alerts.get(key, 'g:owner')).toBeNull();
    expect(await alerts.updateListing(key, hide)).toMatchObject({ revision: 3 });
    expect(await alerts.save(key, 'g:owner', contact, now)).toBeNull();
    expect((await alerts.history(key)).map((x) => x.action)).toEqual(['edit', 'approve', 'edit']);
  });
  it('forgets pending contacts on erasure and ignores a stale batch', async () => {
    const store = create();
    await enableStores(store, now, ['steam', 'epic']);
    await store.upsertUser({ uid: 'g:gone', email });
    const row = await store.releaseAlerts.save(key, 'g:gone', contact, now);
    await store.releaseAlerts.save('sample-game.epic', 'g:gone', contact, now);
    await store.deleteAccountIdentity('g:gone', new Date(now).toISOString());
    expect(await store.releaseAlerts.get(key, 'g:gone')).toBeNull();
    expect(await store.releaseAlerts.get('sample-game.epic', 'g:gone')).toBeNull();
    expect(await store.releaseAlerts.claim(key, row!, now)).toBeNull();
  });
  it('sends only for a reviewed launch and deduplicates overlapping sweeps', async () => {
    const store = create();
    await enableStores(store, now, ['steam', 'epic']);
    const send = vi.fn().mockResolvedValue({ provider: 'test' });
    const deps = { store, now: () => now, mailer: { name: 'fake', send }, pusher: new NoopPusher() };
    await store.upsertUser({ uid: 'g:a', email });
    await store.releaseAlerts.save(key, 'g:a', contact, now);
    await store.releaseAlerts.save('sample-game.epic', 'g:a', contact, now);
    await deliverStoreReleases(deps);
    await publishLink(store);
    expect(await store.releaseAlerts.launch(key, launch, 2)).toBe(true);
    expect(await store.releaseAlerts.launch(key, launch, 2)).toBe(false);
    expect(await store.releaseAlerts.save(key, 'g:late', contact, now)).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await Promise.all([deliverStoreReleases(deps), deliverStoreReleases(deps)]);
    await deliverStoreReleases(deps);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ to: email, text: expect.stringContaining(release.url!) }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(deps.pusher.sent).toHaveLength(1);
    expect(await store.listNotifications('g:a')).toHaveLength(1);
    expect(await store.releaseAlerts.count(key)).toBe(0);
    expect(await store.releaseAlerts.count('sample-game.epic')).toBe(1);
  });
  it('retries failed mail without repeating push, and removes contact on cancellation', async () => {
    const store = create();
    await enableStores(store, now, ['steam', 'epic']);
    const send = vi.fn().mockRejectedValueOnce(Error('down')).mockResolvedValue({ provider: 'test' });
    const deps = { store, now: () => now, mailer: { name: 'fake', send }, pusher: new NoopPusher() };
    await store.releaseAlerts.save(key, 'a:guest', contact, now);
    await publishLink(store);
    await store.releaseAlerts.launch(key, launch, 2);
    await deliverStoreReleases(deps);
    await deliverStoreReleases({ ...deps, now: () => now + 180000 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[1]).toEqual(send.mock.calls[1]?.[1]);
    expect(deps.pusher.sent).toHaveLength(1);
    expect(await store.getUser('a:guest')).toBeNull();
  });
  it('does not restore a cancellation after claiming a batch', async () => {
    const store = create();
    await enableStores(store, now, ['steam', 'epic']);
    const row = await store.releaseAlerts.save(key, 'g:b', contact, now);
    const claim = await store.releaseAlerts.claim(key, row!, now);
    await store.releaseAlerts.cancel(key, 'g:b');
    await store.releaseAlerts.finish(key, claim!, contact, now);
    expect(await store.releaseAlerts.get(key, 'g:b')).toBeNull();
  });
});
