import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { GAME_LANDING_CSP_HEADER, gameLandingProblem, withGameLandingBootstrap } from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import type { Store } from '../platform/store.js';
import { registerGameLandingPreview } from './game-landing-preview.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FAILED_READ_RETRY_MS = 5_000;

export interface GameLandingRouteOptions {
  store: Store;
  ttlMs: number;
  now: () => number;
  // LANDING.html of the published version, or null; unpublished games give null.
  readPublishedLanding: (slug: string) => Promise<string | null>;
  // Builds' sources, for members' previews.
  gamesStore?: GamesStore | null;
  pageHandle?: (slug: string) => Promise<string | null>;
}

export interface GameLandingRouteHandle {
  approvedVersion: (slug: string) => Promise<string | undefined>;
  forget: (slug?: string) => void;
}

type Published = { html: string; sha256: string } | null;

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
    const html = await options.readPublishedLanding(slug);
    const value =
      html !== null && !gameLandingProblem(html)
        ? { html, sha256: createHash('sha256').update(html).digest('hex') }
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

  // A failed landing read must not take the default page down.
  const approvedVersion = async (slug: string) => (await current(slug).catch(() => null))?.sha256;
  registerGameLandingPreview(app, {
    store,
    gamesStore: options.gamesStore ?? null,
    isAllowed: async (slug) => (await allowedSlugs()).has(slug),
    publishedVersion: approvedVersion,
    ...(options.pageHandle ? { pageHandle: options.pageHandle } : {}),
  });

  return {
    approvedVersion,
    forget: (slug) => {
      allowed = null;
      if (slug) published.delete(slug);
      else published.clear();
    },
  };
}
