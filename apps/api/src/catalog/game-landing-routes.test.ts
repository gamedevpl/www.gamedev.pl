import { afterEach, describe, expect, it } from 'vitest';
import { GAME_LANDING_CSP_HEADER, withGameLandingBootstrap } from '@gamedevpl/contract';
import { buildApp } from '../platform/app.js';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';
import {
  createInMemoryLandingStore,
  landingObjectName,
  landingUploadProblem,
  type LandingStore,
} from '../platform/landing-store.js';

const sessionSecret = 'dev-session-secret-change-me';
const SPEC = ['---', 'title: Neon Courier', 'genre: arcade', 'controls: arrows', '---', '', 'Deliver packages.'].join(
  '\n',
);
const LANDING = Buffer.from('<!doctype html><html><body><h1>Neon Courier</h1></body></html>');

const gamesStore = {
  getSourceFile: async (_slug: string, _version: string, path: string) => (path === 'SPEC.md' ? SPEC : null),
  getDerivedArtifact: async () => null,
} as unknown as GamesStore;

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

  async function appWith(store: InMemoryStore, landingStore: LandingStore, clock?: { now: number }) {
    const app = await buildApp({
      store,
      sessionSecret,
      gamePageRoutes: clock
        ? { cacheTtlMs: 60_000, now: () => clock.now, landingStore }
        : { cacheTtlMs: 0, landingStore },
      submissionRoutes: { agentChannel: { gamesStore } },
    });
    apps.push(app);
    return app;
  }

  it('leaves the default page alone until an operator approves a landing', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const landingStore = createInMemoryLandingStore();
    await landingStore.putLanding('neon-courier', LANDING);
    const app = await appWith(store, landingStore);

    const page = await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' });
    expect(page.statusCode).toBe(200);
    expect(page.json().landing).toBeUndefined();

    const landing = await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' });
    expect(landing.statusCode).toBe(404);
  });

  it('serves an approved landing sandboxed, and names its version on the page', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const landingStore = createInMemoryLandingStore();
    const { sha256, bytes } = await landingStore.putLanding('neon-courier', LANDING);
    await store.setLandingPage('neon-courier', { sha256, bytes }, 'g:operator');
    const app = await appWith(store, landingStore);

    const page = await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' });
    expect(page.json().landing).toEqual({ version: sha256 });

    const landing = await app.inject({ method: 'GET', url: `/api/games/neon-courier/landing?v=${sha256}` });
    expect(landing.statusCode).toBe(200);
    expect(landing.headers['content-type']).toContain('text/html');
    expect(landing.headers['content-security-policy']).toBe(GAME_LANDING_CSP_HEADER);
    expect(String(landing.headers['content-security-policy'])).toMatch(/^sandbox allow-scripts;/);
    expect(String(landing.headers['content-security-policy'])).not.toContain('allow-same-origin');
    expect(landing.headers['cache-control']).toBe('private, max-age=60');
    // The per-load channel bootstrap runs before the landing's own scripts.
    expect(landing.body).toBe(withGameLandingBootstrap(LANDING.toString('utf8')));
    expect(landing.body.indexOf('gdpl-landing=')).toBeLessThan(landing.body.indexOf('<h1>'));
  });

  it('withdraws the landing with the approval, and never serves an unpublished game', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const landingStore = createInMemoryLandingStore();
    const { sha256, bytes } = await landingStore.putLanding('neon-courier', LANDING);
    await store.setLandingPage('neon-courier', { sha256, bytes }, 'g:operator');
    await store.setLandingPage('other-game', { sha256, bytes }, 'g:operator');
    const app = await appWith(store, landingStore);

    expect((await app.inject({ method: 'GET', url: '/api/games/other-game/landing' })).statusCode).toBe(404);

    await store.setLandingPage('neon-courier', null, 'g:operator');
    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' })).json().landing).toBeUndefined();
  });

  it('drops a withdrawn landing within one ttl, however the page was cached', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const landingStore = createInMemoryLandingStore();
    const { sha256, bytes } = await landingStore.putLanding('neon-courier', LANDING);
    await store.setLandingPage('neon-courier', { sha256, bytes }, 'g:operator');
    const clock = { now: 0 };
    const app = await appWith(store, landingStore, clock);
    const page = async () => (await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' })).json();

    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' })).statusCode).toBe(200);
    clock.now = 59_000;
    expect((await page()).landing).toEqual({ version: sha256 });
    await store.setLandingPage('neon-courier', null, 'g:operator');
    clock.now = 61_000;
    expect((await page()).landing).toBeUndefined();
    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' })).statusCode).toBe(404);
  });

  it('shows the default page when the approval list cannot be read', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const landingStore = createInMemoryLandingStore();
    const { sha256, bytes } = await landingStore.putLanding('neon-courier', LANDING);
    await store.setLandingPage('neon-courier', { sha256, bytes }, 'g:operator');
    const clock = { now: 0 };
    const app = await appWith(store, landingStore, clock);
    const page = async () => (await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' })).json();

    expect((await page()).landing).toEqual({ version: sha256 });
    store.getLandingPagesConfig = async () => {
      throw new Error('firestore down');
    };
    clock.now = 61_000;
    expect((await page()).landing).toBeUndefined();
    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' })).statusCode).toBe(404);
  });

  it('refuses stored bytes that do not match the approval', async () => {
    const store = new InMemoryStore();
    await publish(store);
    const sha256 = 'a'.repeat(64);
    const tampered: LandingStore = {
      getLanding: async () => LANDING,
      putLanding: async () => ({ sha256, bytes: LANDING.length }),
    };
    await store.setLandingPage('neon-courier', { sha256, bytes: LANDING.length }, 'g:operator');
    const app = await appWith(store, tampered);

    expect((await app.inject({ method: 'GET', url: '/api/games/neon-courier/landing' })).statusCode).toBe(502);
  });
});

describe('landing store', () => {
  it('keeps landings under the game prefix the trash purge removes', () => {
    expect(landingObjectName('cozycraft', 'b'.repeat(64))).toBe(`games/cozycraft/landing/${'b'.repeat(64)}.html`);
    expect(() => landingObjectName('../x', 'b'.repeat(64))).toThrow();
  });

  it('accepts only html documents within the size limit', () => {
    expect(landingUploadProblem(LANDING)).toBeNull();
    expect(landingUploadProblem(Buffer.from('alert(1)'))).toMatch(/doctype/);
    expect(landingUploadProblem(Buffer.alloc(0))).toMatch(/empty/);
  });
});
