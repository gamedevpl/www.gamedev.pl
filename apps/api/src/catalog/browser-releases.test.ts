import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { buildApp } from '../platform/app.js';
import { InMemoryStore } from '../platform/store.js';
import { browserReleases } from './browser-releases.js';
import { createGcsSnapshotStore } from './game-snapshot.js';
import type { GitHubClient } from './github-client.js';

const slug = 'winter-command';
const landing = '<!doctype html><h1>Winter Command</h1>';
const bundle = '<!doctype html><canvas></canvas>';
const sha = (str: string) => createHash('sha256').update(str).digest('hex');
function reader() {
  const original = browserReleases.find((r) => r.entry.slug === slug)!;
  const release = {
    ...original,
    hashes: { ...original.hashes, 'LANDING.html': sha(landing), 'bundle.html': sha(bundle) },
  };
  const objects = new Map([
    ['current.json', JSON.stringify({ snapshotId: 's1' })],
    ['snapshots/s1/catalog.json', '[]'],
    ['browser-releases/' + slug + '/' + sha(bundle), bundle],
    ['browser-releases/' + slug + '/' + sha(landing), landing],
  ]);
  const snapshotReader = createGcsSnapshotStore({
    bucket: 'test',
    releases: [release],
    getAccessToken: async () => 'test',
    fetchImpl: async (url) => {
      const name = decodeURIComponent(String(url).split('/o/')[1]!.split('?')[0]!);
      return objects.has(name) ? new Response(objects.get(name)) : new Response(null, { status: 404 });
    },
  });
  return { snapshotReader, objects };
}
describe('reviewed browser demos', () => {
  it('exposes the same pinned version on fresh and cached reads', async () => {
    const { snapshotReader: r, objects } = reader();
    expect(await r.getCatalog()).toEqual(await r.getCatalogFresh());
    expect(await r.getCatalog()).toMatchObject([{ slug }]);
    expect(await r.getGame(slug)).toMatchObject({ slug, html: bundle });
    expect(r.releaseFiles?.('another-game')).toBeUndefined();
    expect(await r.releaseFiles?.(slug)?.('bundle.html')).toBeNull();
    await expect(r.getMedia(slug, 'bundle.html')).rejects.toThrow('unsafe media filename');
    expect(await r.getMediaObjectName?.(slug, 'cover.png')).toBeNull();
    objects.set('browser-releases/' + slug + '/' + sha(bundle), 'changed');
    await expect(r.getGame(slug)).rejects.toThrow('invalid browser release');
    objects.delete('snapshots/s1/catalog.json');
    expect(await r.getCatalog()).toBeNull();
  });
  it('keeps the normal player, language metadata and operator approval', async () => {
    const store = new InMemoryStore();
    const { snapshotReader } = reader();
    const app = await buildApp({
      store,
      sessionSecret: 'dev-session-secret-change-me',
      publicPlaySlugs: slug,
      gamePageRoutes: { cacheTtlMs: 0 },
      submissionRoutes: {
        githubToken: 'test',
        submissionTokenSecret: 'dev-session-secret-change-me',
        snapshotReader,
        githubClient: {} as GitHubClient,
      },
    });
    try {
      const get = (path: string) => app.inject({ method: 'GET', url: '/api/games/' + slug + path });
      expect((await get('')).json()).toMatchObject({ slug, html: bundle, artifactVersion: sha(bundle) });
      expect((await get('/landing')).statusCode).toBe(404);
      await store.setLandingPage(slug, true, 'g:operator');
      expect((await get('/page')).json()).toMatchObject({
        localizedDescription: { pl: expect.stringContaining('F2') },
        landing: { version: sha(landing) },
      });
      expect((await get('/landing')).body).toContain('<h1>Winter Command</h1>');
      await store.setLandingPage(slug, false, 'g:operator');
      expect((await get('/landing')).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
