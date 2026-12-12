import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { verifyZoneTicket } from '@gamedevpl/zone-core';
import { buildApp } from '../platform/app.js';
import { InMemoryStore } from '../platform/store.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { opsInject, opsTestVerifier } from '../platform/ops-console.fixture.js';
import { isKnownSpaShellPath } from '../platform/spa-paths.js';

const secret = randomUUID();
const id = randomUUID(),
  uid = 'g:studio';
const fieldVersion = '1'.repeat(64);
const format = 'knights-field-v1';
const cookie = (user: string) => ({ cookie: SESSION_COOKIE_NAME + '=' + mintSessionToken(user, secret) });
async function pilot(store = new InMemoryStore()) {
  await store.upsertUser({ uid });
  await store.upsertUser({ uid: 'g:viewer' });
  const app = await buildApp({
    store,
    sessionSecret: secret,
    betaAllowedUids: uid,
    adminUids: uid,
    opsConsole: { verifier: opsTestVerifier },
    spendBrakeRoutes: { internalAuthVerifier: { verify: async (value) => value === 'test-push' } },
    spectators: {
      secret,
      hostUrl: 'https://world.example',
      publisherUid: uid,
      loadBundle: async () => JSON.stringify({ slug: 'knights', format, fieldVersion, html: '<canvas></canvas>' }),
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: URL, options: { body: string }) => {
      const { ticket, enabled } = JSON.parse(options.body);
      const claims = verifyZoneTicket(ticket, secret);
      expect(claims.zone).toBe('live-control');
      if (enabled !== undefined) expect(claims.player).toBe('admin');
      return Response.json({ id, ready: true, enabled: enabled ?? true, viewers: 0, maxViewers: 100 });
    }),
  );
  return app;
}
afterEach(() => {
  vi.unstubAllGlobals();
});
describe('KNIGHTS guest access', () => {
  it('keeps the normal preview and offers no viewer API without pilot configuration', async () => {
    vi.stubEnv('SPECTATOR_ARTIFACT', '');
    const app = await buildApp({ store: new InMemoryStore(), sessionSecret: secret });
    try {
      expect(isKnownSpaShellPath('/watch/knights/' + id)).toBe(false);
      for (const suffix of ['', '/' + id, '/' + id + '/renderer']) {
        expect((await app.inject({ url: '/api/live/knights' + suffix })).statusCode).toBe(404);
      }
      expect(app.hasRoute({ method: 'POST', url: '/api/live/knights/publish' })).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      await app.close();
    }
  });
  it('gives an anonymous guest read-only access during private beta', async () => {
    const app = await pilot();
    try {
      const path = '/api/live/knights/' + id;
      expect(isKnownSpaShellPath('/watch/knights/' + id, true)).toBe(true);
      expect((await app.inject({ url: '/api/live/knights' })).json()).toEqual({ id });
      const guest = await app.inject({ url: path });
      expect(guest.statusCode).toBe(200);
      expect(verifyZoneTicket(guest.json().ticket, secret)).toMatchObject({
        player: 'view',
        slug: 'knights',
        zone: 'live-' + id,
      });
      expect((await app.inject({ url: path + '/renderer' })).json()).toMatchObject({ format });
      expect((await app.inject({ url: '/api/live/knights/' + randomUUID() })).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
  it('routes verified spectator incidents to the host without changing platform limits', async () => {
    const store = new InMemoryStore();
    const app = await pilot(store);
    const before = await store.getCreationLimits();
    const post = (state: string, authorization = 'test-push') =>
      app.inject({
        method: 'POST',
        url: '/api/internal/spend-brake',
        headers: { authorization },
        payload: {
          message: {
            data: Buffer.from(
              JSON.stringify({
                incident: {
                  incident_id: 'new.1',
                  policy_user_labels: { lanes: 'spectators' },
                  state,
                },
              }),
            ).toString('base64'),
          },
        },
      });
    try {
      expect((await post('OPEN', 'unverified')).statusCode).toBe(401);
      expect((await post('CLOSED')).json().paused).toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
      expect((await post('OPEN')).statusCode).toBe(503);
      expect((await post('OPEN')).statusCode).toBe(503);
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ enabled: false, duplicate: false }));
      expect((await post('OPEN')).json().paused).toEqual(['spectators']);
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ enabled: true, duplicate: true }));
      expect((await post('OPEN')).json()).toEqual({ paused: [], reason: 'already_handled' });
      const request = JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body));
      expect(verifyZoneTicket(request.ticket, secret).player).toMatch(/^brake-[a-f0-9]{64}$/);
      expect(await store.getCreationLimits()).toEqual(before);
    } finally {
      await app.close();
    }
  });

  it('separates publishing and the private operator switch', async () => {
    const app = await pilot();
    try {
      const publish = (user: string, version = format, build = fieldVersion) =>
        app.inject({
          method: 'POST',
          url: '/api/live/knights/publish',
          headers: cookie(user),
          payload: { format: version, fieldVersion: build },
        });
      expect((await publish('g:viewer')).statusCode).toBe(403);
      expect((await publish(uid, 'bad')).statusCode).toBe(409);
      expect((await publish(uid, format, '2'.repeat(64))).statusCode).toBe(409);
      const response = await publish(uid);
      expect(response.statusCode).toBe(200);
      expect(verifyZoneTicket(response.json().ticket, secret).player).toBe('publish');
      const command = { method: 'POST' as const, url: '/api/admin/spectators', payload: { enabled: false } };
      expect((await app.inject({ ...command, headers: cookie(uid) })).statusCode).toBe(404);
      expect((await opsInject(app, uid, command)).json().enabled).toBe(false);
    } finally {
      await app.close();
    }
  });
});
