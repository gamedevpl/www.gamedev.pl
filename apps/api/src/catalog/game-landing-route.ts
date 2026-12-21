import type { PublishedListings } from '../store/slices/store-listings.js';
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { GAME_LANDING_CSP_HEADER, gameLandingProblem, withGameLandingBootstrap } from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import type { Store } from '../platform/store.js';
import type { LandingMetadata, LandingSources } from './game-landing-images.js';
import { registerGameLandingPreview } from './game-landing-preview.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FAILED_READ_RETRY_MS = 5_000;

export interface GameLandingRouteOptions {
  store: Store;
  ttlMs: number;
  now: () => number;
  // LANDING.html of the published version, or null; unpublished games give null.
  readPublishedLanding: (slug: string) => Promise<string | LandingSources | null>;
  // Builds' sources, for members' previews.
  gamesStore?: GamesStore | null;
  pageHandle?: (slug: string) => Promise<string | null>;
}

export interface GameLandingRouteHandle {
  isAllowed: (slug: string) => Promise<boolean>;
  approvedLanding: (slug: string) => Promise<LandingMetadata | undefined>;
  forget: (slug?: string) => void;
}

type Published = (LandingSources & { sha256: string }) | null;

// Serves the published landing of allowed games; docs/game-landings.md.
export function registerGameLandingRoute(
  app: FastifyInstance,
  options: GameLandingRouteOptions,
): GameLandingRouteHandle {
  const { store, ttlMs, now } = options;
  const published = new Map<string, { value: Published; expiresAt: number }>();
  let allowed: { slugs: Set<string>; expiresAt: number } | null = null;

  // Re-read every ttl; a failed read shows no landing.
  async function allowedSlugs(): Promise<Set<string>> {
    if (allowed && allowed.expiresAt > now()) return allowed.slugs;
    try {
      const stored = await store.getLandingPagesConfig();
      allowed = { slugs: new Set(Object.keys(stored?.pages ?? {})), expiresAt: now() + ttlMs };
    } catch {
      allowed = { slugs: new Set(), expiresAt: now() + Math.min(ttlMs, FAILED_READ_RETRY_MS) };
    }
    return allowed.slugs;
  }

  async function publishedLanding(slug: string): Promise<Published> {
    const cached = published.get(slug);
    if (cached && cached.expiresAt > now()) return cached.value;
    const result = await options.readPublishedLanding(slug);
    const sources = typeof result === 'string' ? { html: result, image: async () => null } : result;
    const value =
      sources && !gameLandingProblem(sources.html)
        ? { ...sources, sha256: createHash('sha256').update(sources.html).digest('hex') }
        : null;
    if (published.size >= 200) published.clear();
    published.set(slug, { value, expiresAt: now() + ttlMs });
    return value;
  }

  async function current(slug: string): Promise<Published> {
    if (!(await allowedSlugs()).has(slug)) return null;
    return publishedLanding(slug);
  }

  app.get('/api/games/:slug/landing', async (request, reply) => {
    const slug = (request.params as { slug?: string }).slug ?? '';
    if (!SLUG_PATTERN.test(slug)) return reply.status(400).send({ error: 'invalid slug' });
    try {
      const landing = await current(slug);
      if (!landing) return reply.status(404).send({ error: 'not_found' });
      const version = (request.query as { v?: unknown }).v;
      return (
        reply
          .header('content-type', 'text/html; charset=utf-8')
          .header('content-security-policy', GAME_LANDING_CSP_HEADER)
          // Short: a withdrawn or republished landing must change within a minute.
          .header('cache-control', version === landing.sha256 ? 'private, max-age=60' : 'private, no-cache')
          .header('x-robots-tag', 'noindex')
          .send(withGameLandingBootstrap(landing.html))
      );
    } catch (error) {
      request.log.error({ err: error, slug }, 'failed to serve game landing');
      return reply.status(502).send({ error: 'landing unavailable' });
    }
  });

  for (const [file, path] of [
    ['og.png', 'OG.png'],
    ['favicon.png', 'FAVICON.png'],
  ] as const) {
    app.get(`/api/games/:slug/landing/${file}`, async (request, reply) => {
      const { slug } = request.params as { slug: string };
      if (!SLUG_PATTERN.test(slug)) return reply.status(400).send({ error: 'invalid slug' });
      const landing = await current(slug).catch(() => null);
      const bytes = await landing?.image(path).catch(() => null);
      if (!bytes) return reply.status(404).send({ error: 'not_found' });
      return reply
        .type('image/png')
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, max-age=60')
        .send(bytes);
    });
  }

  const storeLinks = new Map<string, { value: PublishedListings; until: number }>();
  async function links(slug: string) {
    const cached = storeLinks.get(slug);
    if (cached && cached.until > now()) return cached.value;
    const value = await store.releaseAlerts.published(slug).catch(() => ({ markets: [] }));
    storeLinks.set(slug, { value, until: now() + Math.min(60000, ttlMs) });
    return value;
  }

  // A failed landing read must not take the default page down.
  const approvedLanding = async (slug: string) => {
    const landing = await current(slug).catch(() => null);
    if (!landing) return undefined;
    const { sha256: version, og, favicon } = landing;
    const storeUrls = await links(slug);
    return {
      version,
      ...storeUrls,
      ...(og && { og }),
      ...(favicon && { favicon }),
    };
  };
  const isAllowed = async (slug: string) => (await allowedSlugs()).has(slug);
  registerGameLandingPreview(app, {
    store,
    gamesStore: options.gamesStore ?? null,
    isAllowed,
    invalidateStores: (slug) => {
      storeLinks.delete(slug);
    },
    publishedVersion: async (slug) => (await approvedLanding(slug))?.version,
    ...(options.pageHandle ? { pageHandle: options.pageHandle } : {}),
  });

  return {
    approvedLanding,
    isAllowed,
    forget: (slug) => {
      allowed = null;
      if (slug) storeLinks.delete(slug);
      else storeLinks.clear();
      if (slug) published.delete(slug);
      else published.clear();
    },
  };
}
