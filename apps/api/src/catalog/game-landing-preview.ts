import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  GAME_LANDING_CSP_HEADER,
  GAME_LANDING_SOURCE_FILE,
  gameLandingProblem,
  withGameLandingBootstrap,
  type GameLandingStatus,
  upcomingStores,
} from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import { releaseKey } from '../store/slices/release-alerts.js';
import { canActOnSlug } from '../platform/game-access-permissions.js';
import { GAMES_PATH_SEGMENT } from '../platform/game-page-segment.js';
import type { Store } from '../platform/store.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;
// How far back the newest build with a landing is looked for.
const LATEST_SCAN = 20;

export interface GameLandingPreviewOptions {
  store: Store;
  gamesStore: GamesStore | null;
  isAllowed: (slug: string) => Promise<boolean>;
  publishedVersion: (slug: string) => Promise<string | undefined>;
  // Owner's handle on the public page, for the preview link.
  pageHandle?: (slug: string) => Promise<string | null>;
}

// Members only: landing status, and any build's landing before release.
export function registerGameLandingPreview(app: FastifyInstance, options: GameLandingPreviewOptions): void {
  const { store, gamesStore } = options;

  async function memberSlug(request: FastifyRequest, reply: FastifyReply): Promise<string | null> {
    const slug = (request.params as { slug?: string }).slug ?? '';
    if (!SLUG_PATTERN.test(slug)) {
      await reply.status(400).send({ error: 'invalid slug' });
      return null;
    }
    const uid = request.user?.uid;
    if (!uid || !(await canActOnSlug(store, slug, uid, 'read'))) {
      await reply.status(404).send({ error: 'not_found' });
      return null;
    }
    return slug;
  }

  async function latestLandingBuild(slug: string) {
    if (!gamesStore) return null;
    const versions = await gamesStore.listVersions(slug, { limit: LATEST_SCAN });
    const found = versions.find((manifest) => manifest.sourceFiles?.includes(GAME_LANDING_SOURCE_FILE));
    return found ? { version: found.version, createdAt: found.createdAt } : null;
  }

  app.get('/api/games/:slug/landing/status', async (request, reply) => {
    const slug = await memberSlug(request, reply);
    if (!slug) return reply;
    const [allowed, publishedVersion, latest, handle] = await Promise.all([
      options.isAllowed(slug),
      options.publishedVersion(slug),
      latestLandingBuild(slug),
      options.pageHandle?.(slug).catch(() => null) ?? null,
    ]);
    // Allowed games live at `/games/<slug>`; the page redirects there once shown.
    const pagePath = !handle
      ? null
      : allowed
        ? `/${GAMES_PATH_SEGMENT}/${slug}`
        : `/${encodeURIComponent(handle)}/${slug}`;
    const status: GameLandingStatus = { allowed, published: publishedVersion !== undefined, latest, pagePath };
    const markets = upcomingStores(slug);
    if (allowed && markets.length)
      status.releaseCounts = Object.fromEntries(
        await Promise.all(
          markets.map(async (market) => [market, await store.releaseAlerts.count(releaseKey({ slug, store: market }))]),
        ),
      );
    return reply.header('cache-control', 'private, no-store').send(status);
  });

  app.get('/api/games/:slug/landing/preview', async (request, reply) => {
    const slug = await memberSlug(request, reply);
    if (!slug) return reply;
    const requested = (request.query as { version?: unknown }).version;
    let version = typeof requested === 'string' && VERSION_PATTERN.test(requested) ? requested : null;
    if (!version || version === 'latest') version = (await latestLandingBuild(slug))?.version ?? null;
    const html = version && gamesStore ? await gamesStore.getSourceFile(slug, version, GAME_LANDING_SOURCE_FILE) : null;
    // Same check as the public read.
    if (!html || gameLandingProblem(html)) return reply.status(404).send({ error: 'not_found' });
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('content-security-policy', GAME_LANDING_CSP_HEADER)
      .header('cache-control', 'private, no-store')
      .header('x-robots-tag', 'noindex')
      .send(withGameLandingBootstrap(html));
  });
}
