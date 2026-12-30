import { PNG } from 'pngjs';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { GAME_LANDING_CSP_HEADER, withGameLandingBootstrap } from '@gamedevpl/contract';
import { buildApp } from '../platform/app.js';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import type { VersionManifest } from '../delivery/games-store.js';
import { createGitHubClient, type RepoFileSource } from './github-client.js';
import type { CatalogGameEntry } from '@gamedevpl/contract';

const sessionSecret = 'dev-session-secret-change-me';
const SPEC = ['---', 'title: Neon Courier', 'genre: arcade', 'controls: arrows', '---', '', 'Deliver packages.'].join(
  '\n',
);
const LANDING = '<!doctype html><html><body><h1>Neon Courier</h1></body></html>';
const AT = '2026-08-01T00:00:00.000Z';
const sha = (html: string) => createHash('sha256').update(html).digest('hex');

// Sources of the published version, LANDING.html swappable per test.
function gamesStoreWith(files: { landing: string | null; images?: Record<string, string> }) {
  return {
    getManifest: async () => ({ sourceFiles: ['LANDING.html', ...Object.keys(files.images ?? {})] }),
    getSourceFile: async (_slug: string, _version: string, path: string) =>
      path === 'SPEC.md' ? SPEC : path === 'LANDING.html' ? files.landing : (files.images?.[path] ?? null),
    getDerivedArtifact: async () => null,
  } as unknown as GamesStore;
}

async function publish(store: InMemoryStore, slug = 'neon-courier'): Promise<void> {
  await store.setPublication({
    slug,
    state: 'published',
    currentVersion: 'v3',
    publishedAt: '2026-08-01T12:00:00.000Z',
  });
}

describe('custom game landings', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function appWith(
    store: InMemoryStore,
    files: { landing: string | null; images?: Record<string, string> },
    clock?: { now: number },
  ) {
    const gamesStore = gamesStoreWith(files);
    const app = await buildApp({
      store,
      sessionSecret,
      gamePageRoutes: clock ? { cacheTtlMs: 60_000, now: () => clock.now, gamesStore } : { cacheTtlMs: 0, gamesStore },
      submissionRoutes: { agentChannel: { gamesStore } },
    });
    apps.push(app);
    return app;
  }

  const page = async (app: Awaited<ReturnType<typeof appWith>>) =>
    (await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' })).json();
  const landing = (app: Awaited<ReturnType<typeof appWith>>, query = '') =>
    app.inject({ method: 'GET', url: `/api/games/neon-courier/landing${query}` });

  it('only serves the published PNGs while the landing is approved', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const card = PNG.sync.write(new PNG({ width: 1200, height: 600 }));
    const icon = PNG.sync.write(new PNG({ width: 64, height: 64 }));
    const images = { 'OG.png': card.toString('base64'), 'FAVICON.png': icon.toString('base64') };
    const app = await appWith(store, { landing: LANDING, images });
    expect((await landing(app, '/og.png')).statusCode).toBe(404);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const info = (await page(app)).landing;
    expect(info).toEqual({ version: sha(LANDING), og: sha('v3'), favicon: sha('v3') });
    const response = await landing(app, '/og.png?v=' + info.og);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.rawPayload).toEqual(card);
    expect((await landing(app, '/favicon.png')).rawPayload).toEqual(icon);
    await store.setLandingPage('neon-courier', false, 'g:operator');
    expect((await landing(app, '/favicon.png')).statusCode).toBe(404);
    expect((await landing(app, '/og.png')).statusCode).toBe(404);
  });

  it('lets visitors probe public landing images without opening other beta routes', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const card = PNG.sync.write(new PNG({ width: 1200, height: 600 }));
    const icon = PNG.sync.write(new PNG({ width: 64, height: 64 }));
    const images = { 'OG.png': card.toString('base64'), 'FAVICON.png': icon.toString('base64') };
    const gamesStore = gamesStoreWith({ landing: LANDING, images });
    const app = await buildApp({
      store,
      sessionSecret,
      betaAllowedUids: 'g:operator',
      publicPlaySlugs: 'neon-courier',
      gamePageRoutes: { cacheTtlMs: 0, gamesStore },
      submissionRoutes: { agentChannel: { gamesStore } },
    });
    apps.push(app);
    const probe = (path: string) => app.inject({ method: 'HEAD', url: '/api/games/' + path });
    const url = 'neon-courier/landing/og.png?v=card';
    expect((await probe(url)).statusCode).toBe(404);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const head = await probe(url);
    expect(head.statusCode).toBe(200);
    expect(head.headers['content-type']).toBe('image/png');
    expect(Number(head.headers['content-length'])).toBe(card.length);
    expect(head.body).toBe('');
    expect((await probe('neon-courier/landing/favicon.png')).statusCode).toBe(200);
    expect((await probe('private-game/landing/og.png')).statusCode).toBe(401);
    expect((await probe('neon-courier/landing/preview')).statusCode).toBe(401);
    expect((await probe('neon-courier')).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/games/' + url })).statusCode).toBe(401);
    await store.setLandingPage('neon-courier', false, 'g:operator');
    expect((await probe(url)).statusCode).toBe(404);
  });

  it('ignores a published LANDING.html until the ops allowlist names the game', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const app = await appWith(store, { landing: LANDING });

    expect((await page(app)).landing).toBeUndefined();
    expect((await landing(app)).statusCode).toBe(404);
  });

  it('serves the published LANDING.html of an allowed game, sandboxed', async () => {
    const store = new InMemoryStore();
    await publish(store);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const app = await appWith(store, { landing: LANDING });

    expect((await page(app)).landing).toEqual({ version: sha(LANDING) });
    const served = await landing(app, `?v=${sha(LANDING)}`);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toContain('text/html');
    expect(served.headers['content-security-policy']).toBe(GAME_LANDING_CSP_HEADER);
    expect(String(served.headers['content-security-policy'])).toMatch(/^sandbox allow-scripts;/);
    expect(served.headers['cache-control']).toBe('private, max-age=60');
    // The per-load channel bootstrap runs before the landing's own scripts.
    expect(served.body).toBe(withGameLandingBootstrap(LANDING));
  });

  it('shows nothing for an allowed game that publishes no landing, or a non-html one', async () => {
    const store = new InMemoryStore();
    await publish(store);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const files = { landing: null as string | null };
    const app = await appWith(store, files);
    expect((await page(app)).landing).toBeUndefined();
    files.landing = '<script>alert(1)</script>';
    expect((await landing(app)).statusCode).toBe(404);
  });

  it('never serves an unpublished game', async () => {
    const store = new InMemoryStore();
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const app = await appWith(store, { landing: LANDING });
    expect((await landing(app)).statusCode).toBe(404);
  });

  it('follows a republish and a withdrawal within one ttl', async () => {
    const store = new InMemoryStore();
    await publish(store);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const files = { landing: LANDING as string | null };
    const clock = { now: 0 };
    const app = await appWith(store, files, clock);

    expect((await page(app)).landing).toEqual({ version: sha(LANDING) });
    const next = LANDING.replace('Neon Courier', 'Neon Courier 2');
    files.landing = next;
    clock.now = 61_000;
    expect((await page(app)).landing).toEqual({ version: sha(next) });
    expect((await landing(app)).body).toBe(withGameLandingBootstrap(next));

    await store.setLandingPage('neon-courier', false, 'g:operator');
    clock.now = 59_000 + 61_000;
    expect((await page(app)).landing).toEqual({ version: sha(next) });
    clock.now = 125_000;
    expect((await page(app)).landing).toBeUndefined();
    expect((await landing(app)).statusCode).toBe(404);
  });

  it('shows the default page when the allowlist cannot be read', async () => {
    const store = new InMemoryStore();
    await publish(store);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const clock = { now: 0 };
    const app = await appWith(store, { landing: LANDING }, clock);

    expect((await page(app)).landing).toEqual({ version: sha(LANDING) });
    store.getLandingPagesConfig = async () => {
      throw new Error('firestore down');
    };
    clock.now = 61_000;
    expect((await page(app)).landing).toBeUndefined();
    expect((await landing(app)).statusCode).toBe(404);
  });

  it('keeps the default page up when the landing source cannot be read', async () => {
    const store = new InMemoryStore();
    await publish(store);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const files = {
      get landing(): string | null {
        throw new Error('bucket down');
      },
    };
    const app = await appWith(store, files);

    const response = await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' });
    expect(response.statusCode).toBe(200);
    expect(response.json().landing).toBeUndefined();
    expect((await landing(app)).statusCode).toBe(502);
  });

  describe('member preview', () => {
    const NEXT = '<!doctype html><html><body><h1>Next landing</h1></body></html>';
    const builds: VersionManifest[] = [
      {
        slug: 'neon-courier',
        version: 'v5',
        createdAt: '2026-08-03T00:00:00.000Z',
        jobId: 7,
        sourceFiles: ['SPEC.md'],
      },
      {
        slug: 'neon-courier',
        version: 'v4',
        createdAt: '2026-08-02T00:00:00.000Z',
        jobId: 7,
        sourceFiles: ['SPEC.md', 'LANDING.html'],
      },
    ];

    async function previewApp(allowed: boolean) {
      return (await previewAppWithStore(allowed)).app;
    }

    async function previewAppWithStore(
      allowed: boolean,
      landingFor = (version: string) => (version === 'v4' ? NEXT : null),
    ) {
      const store = new InMemoryStore();
      await store.upsertUser({ uid: 'g:owner' });
      await store.claimHandle('g:owner', 'nightshift', AT);
      await store.upsertUser({ uid: 'g:stranger' });
      await store.createSubmission(7, 'g:owner', 'Neon Courier');
      await store.setSubmissionSlug(7, 'neon-courier');
      await publish(store);
      if (allowed) await store.setLandingPage('neon-courier', true, 'g:operator');
      const gamesStore = {
        getSourceFile: async (_slug: string, version: string, path: string) =>
          path === 'SPEC.md' ? SPEC : path === 'LANDING.html' ? landingFor(version) : null,
        getDerivedArtifact: async () => null,
        listVersions: async () => builds,
      } as unknown as GamesStore;
      const app = await buildApp({
        store,
        sessionSecret,
        gamePageRoutes: { cacheTtlMs: 0, gamesStore },
        submissionRoutes: { agentChannel: { gamesStore } },
      });
      apps.push(app);
      return { app, store };
    }
    const as = (uid: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` });

    it('shows the owner the newest build landing, sandboxed, before it is public', async () => {
      const app = await previewApp(true);
      const res = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/preview',
        headers: as('g:owner'),
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-security-policy']).toBe(GAME_LANDING_CSP_HEADER);
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.body).toBe(withGameLandingBootstrap(NEXT));

      const status = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/status',
        headers: as('g:owner'),
      });
      expect(status.json()).toEqual({
        allowed: true,
        canManageStores: true,
        releaseCounts: { appStore: 0, googlePlay: 0, tiktok: 0, steam: 0, epic: 0 },
        listings: Object.fromEntries(
          ['appStore', 'googlePlay', 'tiktok', 'steam', 'epic'].map((store) => [
            store,
            { revision: 0, mode: 'hidden', url: null, proposal: null },
          ]),
        ),
        published: false,
        latest: { version: 'v4', createdAt: '2026-08-02T00:00:00.000Z' },
        pagePath: '/games/neon-courier',
      });
    });

    it('gives an accepted editor the same preview and the owner address', async () => {
      const { app, store } = await previewAppWithStore(true);
      await store.upsertUser({ uid: 'g:editor' });
      await store.ensureGameAccess('neon-courier', 'g:owner', AT, AT);
      const code = (await store.ensureRecipientCode('g:editor', AT))!;
      await store.createEditorInvitation('neon-courier', 'g:owner', 'g:editor', AT, code);
      const invite = (await store.getEditorInvite('neon-courier', 'g:editor', AT))!;
      await store.acceptEditorInvitation('neon-courier', 'g:editor', AT, invite.inviteId);

      const res = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/preview?version=v4',
        headers: as('g:editor'),
      });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe(withGameLandingBootstrap(NEXT));
      const status = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/status',
        headers: as('g:editor'),
      });
      expect(status.json().pagePath).toBe('/games/neon-courier');
      expect(status.json().canManageStores).toBe(false);
      const put = (uid: string, extra: object = {}) =>
        app.inject({
          method: 'PUT',
          url: '/api/games/neon-courier/landing/stores',
          headers: as(uid),
          payload: { mode: 'upcoming', url: null, store: 'steam', revision: 0, ...extra },
        });
      expect((await put('g:editor')).statusCode).toBe(403);
      expect((await put('g:owner', { by: 'g:other' })).statusCode).toBe(400);
      expect((await put('g:owner', { mode: 'available' })).statusCode).toBe(400);
      expect((await put('g:owner', { url: 'https://example.com/' })).statusCode).toBe(400);
      const link = 'https://store.steampowered.com/app/1234/';
      expect((await put('g:owner', { url: link })).json()).toEqual({
        mode: 'upcoming',
        revision: 1,
        url: null,
        proposal: { mode: 'upcoming', url: link },
      });
      expect((await put('g:owner')).statusCode).toBe(409);
      expect(await store.releaseAlerts.published('neon-courier')).toEqual({ markets: ['steam'] });
      expect((await store.releaseAlerts.targets()).some((x) => x.slug === 'neon-courier')).toBe(true);
      expect((await put('g:owner', { mode: 'hidden', revision: 1 })).statusCode).toBe(200);
      expect(await store.releaseAlerts.published('neon-courier')).toEqual({ markets: [] });
    });

    it('hides previews and status from everyone but members', async () => {
      const app = await previewApp(true);
      for (const headers of [{}, as('g:stranger')]) {
        for (const path of ['preview?version=v4', 'status']) {
          const res = await app.inject({ method: 'GET', url: `/api/games/neon-courier/landing/${path}`, headers });
          expect(res.statusCode).toBe(404);
        }
      }
    });

    it('refuses in preview what the public page would refuse', async () => {
      const bad: Record<string, string> = {
        v4: '<html><body>no doctype</body></html>',
        v5: `<!doctype html><html><body>${'x'.repeat(4 * 1024 * 1024)}</body></html>`,
      };
      const { app, store } = await previewAppWithStore(true, (version) => bad[version] ?? null);
      for (const version of ['v4', 'v5']) {
        const preview = await app.inject({
          method: 'GET',
          url: `/api/games/neon-courier/landing/preview?version=${version}`,
          headers: as('g:owner'),
        });
        expect(preview.statusCode).toBe(404);
        await store.setPublication({
          slug: 'neon-courier',
          state: 'published',
          currentVersion: version,
          publishedAt: '2026-08-04T00:00:00.000Z',
        });
        expect((await landing(app)).statusCode).toBe(404);
      }
    });

    it('404s a build without a landing', async () => {
      const app = await previewApp(false);
      const res = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/preview?version=v5',
        headers: as('g:owner'),
      });
      expect(res.statusCode).toBe(404);
      const status = await app.inject({
        method: 'GET',
        url: '/api/games/neon-courier/landing/status',
        headers: as('g:owner'),
      });
      expect(status.json()).toMatchObject({ allowed: false, published: false });
    });
  });

  it('serves an allowed repo-lane game with no GamesStore version', async () => {
    const favicon = PNG.sync.write(new PNG({ width: 64, height: 64 }));
    const repoFiles: Record<string, string> = {
      'games/neon-courier/SPEC.md': SPEC,
      'games/neon-courier/LANDING.html': LANDING,
    };
    const files: RepoFileSource = {
      readText: async (path) => repoFiles[path] ?? null,
      readBytes: async (path) => (path === 'games/neon-courier/FAVICON.png' ? favicon : Buffer.from('broken')),
    };
    const githubClient = createGitHubClient({
      token: 'unused',
      repo: 'gamedevpl/games',
      fetchImpl: async () => {
        throw new Error('no network in this test');
      },
      files,
    });
    const store = new InMemoryStore();
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const entry = {
      slug: 'neon-courier',
      title: 'Neon Courier',
      genre: 'arcade',
      controls: 'arrows',
      status: 'published',
      submittedBy: 'nightshift',
    } as unknown as CatalogGameEntry;
    const app = await buildApp({
      store,
      sessionSecret,
      gamePageRoutes: {
        cacheTtlMs: 0,
        gamesStore: null,
        githubClient,
        getRepoPublishedCatalogEntry: async (slug) => (slug === 'neon-courier' ? entry : null),
      },
    });
    apps.push(app);

    expect(await store.getPublication('neon-courier')).toBeNull();
    expect((await page(app)).landing).toEqual({ version: sha(LANDING), favicon: expect.any(String) });
    expect((await landing(app, '/favicon.png')).rawPayload).toEqual(favicon);
    expect((await landing(app, '/og.png')).statusCode).toBe(404);
    const served = await landing(app, `?v=${sha(LANDING)}`);
    expect(served.statusCode).toBe(200);
    expect(served.body).toBe(withGameLandingBootstrap(LANDING));
  });

  it('asks again for games approved under the per-file model', async () => {
    const store = new InMemoryStore();
    await publish(store);
    store.seedLandingPagesDocument({
      pages: { 'neon-courier': { sha256: sha(LANDING), updatedAt: AT, updatedBy: 'g:operator' } },
    });
    const app = await appWith(store, { landing: LANDING });

    expect((await page(app)).landing).toBeUndefined();
    expect((await landing(app)).statusCode).toBe(404);
    const config = await store.getLandingPagesConfig();
    expect(config.pages).toEqual({});
    expect(config.legacySlugs).toEqual(['neon-courier']);

    await store.setLandingPage('neon-courier', true, 'g:operator');
    expect((await page(app)).landing).toEqual({ version: sha(LANDING) });
    const after = await store.getLandingPagesConfig();
    expect(after.legacySlugs ?? []).toEqual([]);
    expect(after.version).toBe(2);
  });
});
