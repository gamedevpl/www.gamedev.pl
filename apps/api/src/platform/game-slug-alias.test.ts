import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { publicGamePagePath, rewriteGameSlugAliasUrl } from './game-slug-alias.js';
import { renderShareMeta, shareableGameSlug } from './share-meta.js';
import { InMemoryStore } from './store.js';
import { publicGameSlug } from '@gamedevpl/contract';
import { createSlugResolver } from '../catalog/slug-resolver.js';

describe('public game slugs', () => {
  it('rewrites API paths to the stored slug', () => {
    expect(rewriteGameSlugAliasUrl('/api/games/sunny-transport/page')).toBe('/api/games/transport-tycoon-remake/page');
    expect(rewriteGameSlugAliasUrl('/api/games/sunny-transport/landing?v=1&lang=pl')).toBe(
      '/api/games/transport-tycoon-remake/landing?v=1&lang=pl',
    );
    expect(rewriteGameSlugAliasUrl('/api/games/knights/page')).toBe('/api/games/knights/page');
    expect(rewriteGameSlugAliasUrl('/play/sunny-transport')).toBe('/play/sunny-transport');
  });

  it('names the public address of a stored slug page', () => {
    expect(publicGamePagePath('/play/transport-tycoon-remake')).toBe('/play/sunny-transport');
    expect(publicGamePagePath('/ay/transport-tycoon-remake')).toBe('/ay/sunny-transport');
    expect(publicGamePagePath('/embed/transport-tycoon-remake')).toBe('/embed/sunny-transport');
    expect(publicGamePagePath('/games/transport-tycoon-remake')).toBe('/games/sunny-transport');
    expect(publicGamePagePath('/gtanczyk/transport-tycoon-remake')).toBe('/gtanczyk/sunny-transport');
    expect(publicGamePagePath('/games/sunny-transport')).toBeNull();
    expect(publicGamePagePath('/play/knights')).toBeNull();
    expect(publicGamePagePath('/studio/transport-tycoon-remake')).toBeNull();
  });

  it('redirects page requests and serves API requests under the public slug', async () => {
    const app = await buildApp({ store: new InMemoryStore(), sessionSecret: 'dev-session-secret-change-me' });
    app.get('/api/test-slug/:slug', async (request) => ({
      isStored: (request.params as { slug: string }).slug === 'transport-tycoon-remake',
    }));
    const moved = await app.inject({ method: 'GET', url: '/games/transport-tycoon-remake?utm_source=x' });
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe('/games/sunny-transport?utm_source=x');
    const api = await app.inject({ method: 'GET', url: '/api/test-slug/sunny-transport' });
    expect(api.json()).toEqual({ isStored: true });
    await app.close();
  });

  it('shares the public address and reads either', () => {
    expect(shareableGameSlug('/games/sunny-transport')).toBe('transport-tycoon-remake');
    expect(shareableGameSlug('/play/sunny-transport')).toBe('transport-tycoon-remake');
    const entry = {
      slug: 'transport-tycoon-remake',
      title: 'Sunny Transport',
      genre: 'tycoon',
      tagline: null,
      media: null,
    };
    const { tags } = renderShareMeta({ entry, origin: 'https://www.gamedev.pl', landing: { version: 'v' } } as never);
    expect(tags).toContain('content="https://www.gamedev.pl/games/sunny-transport"');
  });

  it('passes slugs without an alias through, inherited names included', () => {
    expect(publicGameSlug('constructor')).toBe('constructor');
    expect(publicGameSlug('to-string')).toBe('to-string');
  });

  it('keeps public slugs away from new games', async () => {
    const { isSlugClaimed } = createSlugResolver({ store: new InMemoryStore(), isSlugPublished: async () => false });
    expect(await isSlugClaimed('sunny-transport')).toBe(true);
    expect(await isSlugClaimed('sunny-transit')).toBe(false);
  });
});
