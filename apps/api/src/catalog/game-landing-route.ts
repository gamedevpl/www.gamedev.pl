import type { FastifyInstance } from 'fastify';
import { GAME_LANDING_CSP_HEADER, withGameLandingBootstrap } from '@gamedevpl/contract';
import { landingSha256, type LandingStore } from '../platform/landing-store.js';
import type { Store } from '../platform/store.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FAILED_READ_RETRY_MS = 5_000;

export interface GameLandingRouteOptions {
  store: Store;
  landingStore: LandingStore | null;
  ttlMs: number;
  now: () => number;
  // Published on either lane; unpublished games never show a landing.
  isPublished: (slug: string) => Promise<boolean>;
}

export interface GameLandingRouteHandle {
  approvedVersion: (slug: string) => Promise<string | undefined>;
  forget: () => void;
}

// Serves approved landings; docs/game-landings.md.
export function registerGameLandingRoute(
  app: FastifyInstance,
  options: GameLandingRouteOptions,
): GameLandingRouteHandle {
  const { store, landingStore, ttlMs, now } = options;
  const bodies = new Map<string, Buffer>();
  let approved: { pages: Map<string, string>; expiresAt: number } | null = null;

  // Re-read every ttl; a failed read shows no landing.
  async function approvedLandings(): Promise<Map<string, string>> {
    if (approved && approved.expiresAt > now()) return approved.pages;
    try {
      const stored = await store.getLandingPagesConfig();
      const pages = new Map(Object.entries(stored?.pages ?? {}).map(([slug, entry]) => [slug, entry.sha256]));
      approved = { pages, expiresAt: now() + ttlMs };
    } catch {
      approved = { pages: new Map(), expiresAt: now() + Math.min(ttlMs, FAILED_READ_RETRY_MS) };
    }
    return approved.pages;
  }

  async function approvedVersion(slug: string): Promise<string | undefined> {
    return landingStore ? (await approvedLandings()).get(slug) : undefined;
  }

  async function storedBody(slug: string, sha256: string): Promise<Buffer | 'missing' | 'mismatch'> {
    const cached = bodies.get(sha256);
    if (cached) return cached;
    const stored = await landingStore!.getLanding(slug, sha256);
    if (!stored) return 'missing';
    // The approval names bytes; anything else is refused, never served.
    if (landingSha256(stored) !== sha256) return 'mismatch';
    if (bodies.size >= 16) bodies.clear();
    bodies.set(sha256, stored);
    return stored;
  }

  app.get('/api/games/:slug/landing', async (request, reply) => {
    const slug = (request.params as { slug?: string }).slug ?? '';
    if (!SLUG_PATTERN.test(slug)) return reply.status(400).send({ error: 'invalid slug' });
    try {
      const sha256 = await approvedVersion(slug);
      if (!sha256 || !(await options.isPublished(slug))) return reply.status(404).send({ error: 'not_found' });
      const body = await storedBody(slug, sha256);
      if (body === 'missing' || body === 'mismatch') {
        request.log.error({ slug, sha256, problem: body }, 'approved landing is not servable');
        return reply.status(body === 'missing' ? 404 : 502).send({ error: 'landing unavailable' });
      }
      const version = (request.query as { v?: unknown }).v;
      return (
        reply
          .header('content-type', 'text/html; charset=utf-8')
          .header('content-security-policy', GAME_LANDING_CSP_HEADER)
          // Short: a withdrawn landing must leave browsers within a minute.
          .header('cache-control', version === sha256 ? 'private, max-age=60' : 'private, no-cache')
          .header('x-robots-tag', 'noindex')
          .send(withGameLandingBootstrap(body.toString('utf8')))
      );
    } catch (error) {
      request.log.error({ err: error, slug }, 'failed to serve game landing');
      return reply.status(502).send({ error: 'landing unavailable' });
    }
  });

  return {
    approvedVersion,
    forget: () => {
      approved = null;
    },
  };
}
