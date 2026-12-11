import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';

const SPEC = ['---', 'title: Neon Courier', 'genre: arcade', 'controls: arrows', '---', '', '# Neon Courier'].join(
  '\n',
);
const publisher = {
  legalName: 'Studio Nocne',
  legalNameEn: 'Night Studio',
  registrationNumber: '1234567890',
  registeredAddress: 'Main St 1, Warsaw',
};

async function appWith(gameJson: string | null) {
  const store = new InMemoryStore();
  await store.setPublication({
    slug: 'neon-courier',
    state: 'published',
    currentVersion: 'v3',
    publishedAt: '2026-08-01T12:00:00.000Z',
  });
  const files: Record<string, string | null> = { 'SPEC.md': SPEC, 'GAME.json': gameJson };
  const gamesStore = {
    getSourceFile: async (_slug: string, _version: string, path: string) => files[path] ?? null,
    getDerivedArtifact: async () => null,
  } as unknown as GamesStore;
  return buildApp({
    store,
    sessionSecret: 'dev-session-secret-change-me',
    gamePageRoutes: { cacheTtlMs: 0 },
    submissionRoutes: { agentChannel: { gamesStore } },
  });
}

describe('game page publisher', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  it('returns the publisher declared in GAME.json', async () => {
    const app = await appWith(JSON.stringify({ publisher }));
    apps.push(app);
    const response = await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' });
    expect(response.statusCode).toBe(200);
    expect(response.json().publisher).toEqual(publisher);
  });

  it('omits the publisher when GAME.json declares none', async () => {
    const app = await appWith(JSON.stringify({}));
    apps.push(app);
    const response = await app.inject({ method: 'GET', url: '/api/games/neon-courier/page' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).not.toHaveProperty('publisher');
  });
});
