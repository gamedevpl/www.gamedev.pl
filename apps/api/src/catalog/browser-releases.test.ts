import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { buildApp } from '../platform/app.js';
import { InMemoryStore } from '../platform/store.js';
import { RELEASE_POINTER, parseReleaseManifest } from './browser-releases.js';
import { createGcsSnapshotStore } from './game-snapshot.js';
import type { GitHubClient } from './github-client.js';

const slug = 'sample-demo';
const landing = '<!doctype html><h1>Example</h1>';
const bundle = '<!doctype html><canvas></canvas>';
const sha = (str: string) => createHash('sha256').update(str).digest('hex');
const description = { en: 'Trial', pl: 'Próba' };
const release = {
  slug,
  title: 'Example',
  controls: 'Drag',
  genre: 'Puzzle',
  orientation: 'any',
  touch: 'native',
  saves: null,
  coverName: 'gameplay',
  tagline: description,
  description,
  hashes: {
    'LANDING.html': sha(landing),
    'bundle.html': sha(bundle),
    'OG.png': sha('png'),
    'FAVICON.png': sha('icon'),
    'cover.png': sha('cover'),
  },
};
function reader() {
  let now = 0;
  let probes = 0;
  const assets = new Map<string, string>();
  const snapshots = new Map([
    ['current.json', JSON.stringify({ snapshotId: 's1' })],
    ['snapshots/s1/catalog.json', '[]'],
  ]);
  function publish(games: (typeof release)[]) {
    const json = JSON.stringify({ version: 1, releases: games });
    const key = 'browser-releases/manifests/' + sha(json) + '.json';
    assets.set(key, json);
    assets.set(RELEASE_POINTER, sha(json));
    return key;
  }
  function stage(content: string) {
    assets.set('browser-releases/' + slug + '/' + sha(content), content);
    return sha(content);
  }
  [bundle, landing, 'png', 'icon', 'cover'].forEach(stage);
  const key = publish([release]);
  const snapshotReader = createGcsSnapshotStore({
    bucket: 'snapshots',
    releasesBucket: 'releases',
    now: () => now,
    getAccessToken: async () => 'test',
    fetchImpl: async (url) => {
      const name = decodeURIComponent(String(url).split('/o/')[1]!.split('?')[0]!);
      if (name === RELEASE_POINTER) probes++;
      const objects = String(url).includes('/b/releases/') ? assets : snapshots;
      return objects.has(name) ? new Response(objects.get(name)) : new Response(null, { status: 404 });
    },
  });
  return {
    snapshotReader,
    assets,
    snapshots,
    key,
    stage,
    publish,
    probes: () => probes,
    expire: () => {
      now += 61000;
    },
  };
}
describe('reviewed browser demos', () => {
  it('serves verified bytes and keeps the private registry out of the catalog', async () => {
    const { snapshotReader: r, assets, snapshots, probes } = reader();
    const [catalog, game] = await Promise.all([r.getCatalog(), r.getGame(slug)]);
    expect(probes()).toBe(1);
    expect(catalog).toEqual(await r.getCatalogFresh());
    expect(probes()).toBe(2);
    expect(catalog).toMatchObject([{ slug, status: 'published', media: { screenshots: [{ file: 'cover.png' }] } }]);
    expect(catalog?.[0]).not.toHaveProperty('hashes');
    expect(catalog?.[0]).not.toHaveProperty('description');
    expect(game).toMatchObject({ slug, html: bundle });
    expect(await r.releaseFiles?.('another-game')).toBeUndefined();
    expect(await (await r.releaseFiles?.(slug))?.('bundle.html')).toBeNull();
    await expect(r.getMedia(slug, 'bundle.html')).rejects.toThrow('unsafe media filename');
    expect(await r.getMediaObjectName?.(slug, 'cover.png')).toBeNull();
    expect((await r.getMedia(slug, 'cover.png'))?.body.toString()).toBe('cover');
    assets.set('browser-releases/' + slug + '/' + sha(bundle), 'changed');
    await expect(r.getGame(slug)).rejects.toThrow('invalid browser release');
    snapshots.delete('snapshots/s1/catalog.json');
    expect(await r.getCatalog()).toBeNull();
  });
  it('credits a release to its creator on the catalog, page and profile', async () => {
    const { snapshotReader: r, publish, expire } = reader();
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:ada' });
    await store.claimHandle('g:ada', 'ada', '2026-08-01T00:00:00.000Z');
    await store.updateCreatorProfile('g:ada', { profileName: 'Ada L' });
    expect((await r.getCatalog())?.[0]).toMatchObject({ submittedBy: 'gamedev-platform', standalone: true });
    expect((await r.getCatalog())?.[0]).not.toHaveProperty('creatorHandle');
    publish([{ ...release, creatorHandle: 'ada' } as typeof release]);
    expire();
    const app = await buildApp({
      store,
      snapshotReader: r,
      submissionRoutes: {
        githubToken: 'test',
        submissionTokenSecret: 'dev-session-secret-change-me',
        githubClient: {} as GitHubClient,
        snapshotReader: r,
      },
    });
    const get = async (url: string) => (await app.inject({ url })).json();
    expect(await get('/api/catalog')).toMatchObject([{ slug, creatorHandle: 'ada', standalone: true }]);
    expect(await get(`/api/games/${slug}/page`)).toMatchObject({
      creator: { handle: 'ada' },
      platformAuthored: false,
      entry: { submittedBy: 'Ada L', creatorHandle: 'ada' },
    });
    expect((await get('/api/creators/ada')).games).toMatchObject([
      { slug, submittedBy: 'Ada L', creatorHandle: 'ada' },
    ]);
    expect(await r.releasesBy?.('grace')).toEqual([]);
    await app.close();
  });
  it('rejects a reserved or malformed creator handle', () => {
    for (const creatorHandle of ['gamedevpl', 'Ada', 'a b']) {
      const json = JSON.stringify({ version: 1, releases: [{ ...release, creatorHandle }] });
      expect(() => parseReleaseManifest(Buffer.from(json))).toThrow();
    }
  });
  it('pins the page during a refresh and switches builds without restarting', async () => {
    const { snapshotReader: r, stage, publish, expire } = reader();
    const files = await r.releaseFiles?.(slug);
    const next = {
      ...release,
      hashes: { ...release.hashes, 'bundle.html': stage('new build'), 'OG.png': stage('new image') },
    };
    publish([next]);
    expect((await r.getGame(slug))?.html).toBe(bundle);
    await r.getCatalogFresh();
    expect((await r.getGame(slug))?.html).toBe('new build');
    expect(await files?.('OG.png')).toBe(Buffer.from('png').toString('base64'));
    expect(await (await r.releaseFiles?.(slug))?.('OG.png')).toBe(Buffer.from('new image').toString('base64'));
    publish([release]);
    expire();
    expect((await r.getGame(slug))?.html).toBe(bundle);
    publish([]);
    expire();
    expect(await r.getCatalog()).toEqual([]);
    expect(await r.getGame(slug)).toBeNull();
  });
  it('hides demos after registry failure, keeps the base catalog and fails freshness checks', async () => {
    const { snapshotReader: r, assets, key, snapshots, expire, publish } = reader();
    snapshots.set('snapshots/s1/catalog.json', JSON.stringify([{ slug: 'normal' }]));
    expect(await r.getGame(slug)).toBeTruthy();
    expire();
    assets.delete(RELEASE_POINTER);
    expect(await r.getCatalog()).toEqual([{ slug: 'normal' }]);
    expect(await r.getGame(slug)).toBeNull();
    await expect(r.getCatalogFresh()).rejects.toThrow();
    publish([release]);
    assets.set(key, '{"version":1,"releases":[]}');
    await expect(r.getCatalogFresh()).rejects.toThrow('invalid browser release');
    expect(await r.getGame(slug)).toBeNull();
    publish([release]);
    expect(await r.getCatalogFresh()).toHaveLength(2);
  });
  it('rejects malformed or duplicate approvals and an unseparated bucket', () => {
    for (const releases of [
      [release, release],
      [{ ...release, slug: '../x' }],
      [{ ...release, token: 'extra' }],
      [{ ...release, hashes: { ...release.hashes, 'OG.png': 'bad' } }],
    ]) {
      expect(() => parseReleaseManifest(Buffer.from(JSON.stringify({ version: 1, releases })))).toThrow();
    }
    expect(() => createGcsSnapshotStore({ bucket: 'shared', releasesBucket: 'shared' })).toThrow('separate');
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
        localizedDescription: { pl: 'Próba' },
        landing: { version: sha(landing) },
      });
      expect((await get('/landing')).body).toContain('<h1>Example</h1>');
      await store.setLandingPage(slug, false, 'g:operator');
      expect((await get('/landing')).statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
