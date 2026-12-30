import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogEntryFromSpec } from '../catalog/github-client.js';
import { registerSpaShellFallback } from './spa-shell-fallback.js';

const SHELL = '<!doctype html><html><head><title>gamedev.pl</title></head><body></body></html>';

describe('registerSpaShellFallback', () => {
  const app = Fastify();

  beforeAll(async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'spa-shell-'));
    await writeFile(path.join(root, 'index.html'), SHELL);
    await app.register(fastifyStatic, { root, wildcard: false });
    registerSpaShellFallback(app, {
      readIndexHtml: async () => SHELL,
      getCatalogEntry: async (slug) =>
        slug === 'public-game'
          ? catalogEntryFromSpec(slug, '---\ntitle: Żółw\n---\n', () =>
              JSON.stringify({ captures: { cover: { file: 'cover.png' } } }),
            )
          : null,
      isShareable: async (slug) => slug !== 'walled-game',
      isPastWall: async (slug) => slug !== 'walled-game',
      store: {
        getPublication: async () => null,
        getCatalogEnrichment: async () => null,
        getUserByHandle: async (handle: string) =>
          handle === 'alice' ? { uid: 'u1', handle, createdAt: '2026-01-01T00:00:00Z' } : null,
        getHandleReservation: async () => null,
        getUser: async () => null,
      } as never,
      gamesStore: {} as never,
    });
    await app.ready();
  });

  afterAll(() => app.close());

  async function get(url: string) {
    const res = await app.inject({ method: 'GET', url });
    return { status: res.statusCode, robots: res.headers['x-robots-tag'] };
  }

  it('answers a preview probe like GET without sending the HTML', async () => {
    const url = '/games/public-game?ref=x';
    const head = await app.inject({ method: 'HEAD', url });
    const page = await app.inject({ method: 'GET', url });
    expect(page.body).toContain('summary_large_image');
    expect(page.body).toContain('cover.png');
    expect(head.statusCode).toBe(200);
    expect(head.headers['content-type']).toBe(page.headers['content-type']);
    expect(head.headers['content-length']).toBe(String(Buffer.byteLength(page.body)));
    expect(head.headers['cache-control']).toBe('no-cache');
    expect(head.body).toBe('');
  });

  // 'empty' is what an old service worker sends for an import.
  it.each([undefined, 'script', 'empty'])('hands a stale shell a reload for a dropped chunk (%s)', async (dest) => {
    const headers = dest ? { 'sec-fetch-dest': dest } : {};
    const res = await app.inject({ method: 'GET', url: '/assets/App-old.js', headers });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/javascript');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('location.reload()');
  });

  it.each([
    ['/assets/tsWorker-old.js', 'worker'],
    ['/assets/App-old.css', 'style'],
    ['/missing.js', 'script'],
  ])('keeps an honest 404 for %s', async (url, dest) => {
    const res = await app.inject({ method: 'GET', url, headers: { 'sec-fetch-dest': dest } });
    expect(res.statusCode).toBe(404);
  });

  it.each(['/games/walled-game', '/play/gone-game', '/studio/abc/build', '/api/missing', '/missing.js'])(
    'keeps GET visibility and status for HEAD %s',
    async (url) => {
      const head = await app.inject({ method: 'HEAD', url });
      const page = await get(url);
      expect(head.statusCode).toBe(page.status);
      expect(head.headers['x-robots-tag']).toBe(page.robots);
    },
  );

  it('boots real pages with 200', async () => {
    expect(await get('/')).toEqual({ status: 200, robots: undefined });
    expect(await get('/alice')).toEqual({ status: 200, robots: undefined });
  });

  it('answers missing creators and games with 404', async () => {
    expect((await get('/nobody_here')).status).toBe(404);
    expect((await get('/creators/nobody_here')).status).toBe(404);
    expect((await get('/play/gone-game')).status).toBe(404);
    expect((await get('/no/such/route')).status).toBe(404);
  });

  it('keeps private workspaces and walled games out of the index', async () => {
    expect(await get('/status/abc')).toEqual({ status: 200, robots: 'noindex' });
    expect(await get('/studio/abc/build')).toEqual({ status: 200, robots: 'noindex' });
    expect(await get('/play/walled-game')).toEqual({ status: 200, robots: 'noindex' });
  });
});
