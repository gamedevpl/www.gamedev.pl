import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { GAME_LANDING_CSP_HEADER, withGameLandingBootstrap } from '@gamedevpl/contract';
import { buildApp } from '../platform/app.js';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import type { VersionManifest } from '../delivery/games-store.js';

const sessionSecret = 'dev-session-secret-change-me';
const SPEC = ['---', 'title: Neon Courier', 'genre: arcade', 'controls: arrows', '---', '', 'Deliver packages.'].join(
  '\n',
);
const LANDING = '<!doctype html><html><body><h1>Neon Courier</h1></body></html>';
const sha = (html: string) => createHash('sha256').update(html).digest('hex');

// Sources of the published version, LANDING.html swappable per test.
function gamesStoreWith(files: { landing: string | null }) {
  return {
    getSourceFile: async (_slug: string, _version: string, path: string) =>
      path === 'SPEC.md' ? SPEC : path === 'LANDING.html' ? files.landing : null,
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

  async function appWith(store: InMemoryStore, files: { landing: string | null }, clock?: { now: number }) {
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
      const store = new InMemoryStore();
      await store.upsertUser({ uid: 'g:owner' });
      await store.upsertUser({ uid: 'g:stranger' });
      await store.createSubmission(7, 'g:owner', 'Neon Courier');
      await store.setSubmissionSlug(7, 'neon-courier');
      await publish(store);
      if (allowed) await store.setLandingPage('neon-courier', true, 'g:operator');
      const gamesStore = {
        getSourceFile: async (_slug: string, version: string, path: string) =>
          path === 'SPEC.md' ? SPEC : path === 'LANDING.html' ? (version === 'v4' ? NEXT : null) : null,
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
      return app;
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
        published: false,
        latest: { version: 'v4', createdAt: '2026-08-02T00:00:00.000Z' },
      });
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
});
