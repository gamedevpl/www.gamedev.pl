import { z } from 'zod';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  GAME_LANDING_CSP_HEADER,
  GAME_LANDING_SOURCE_FILE,
  gameLandingProblem,
  withGameLandingBootstrap,
  type GameLandingStatus,
  releaseMarkets,
  storeProductUrl,
} from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import { releaseKey } from '../store/slices/release-alerts.js';
import { canActOnSlug } from '../platform/game-access-permissions.js';
import { GAMES_PATH_SEGMENT } from '../platform/game-page-segment.js';
import { storeLinkWriter } from '../platform/store-link-access.js';
import type { Store } from '../platform/store.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;
// How far back the newest build with a landing is looked for.
const LATEST_SCAN = 20;

export interface GameLandingPreviewOptions {
  store: Store;
  gamesStore: GamesStore | null;
  invalidateStores?: (slug: string) => void;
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
    if (allowed) {
      status.canManageStores =
        storeLinkWriter(request) !== null && (await canActOnSlug(store, slug, request.user!.uid, 'publish'));
      const rows = await Promise.all(
        releaseMarkets.map(async (market) => {
          const key = releaseKey({ slug, store: market });
          const [listing, pending] = await Promise.all([
            store.releaseAlerts.listing(key),
            store.releaseAlerts.count(key),
          ]);
          return { market, listing, pending };
        }),
      );
      status.listings = Object.fromEntries(rows.map((row) => [row.market, row.listing]));
      status.releaseCounts = Object.fromEntries(rows.map((row) => [row.market, row.pending]));
    }
    return reply.header('cache-control', 'private, no-store').send(status);
  });

  const change = z
    .object({
      store: z.enum(releaseMarkets),
      revision: z.number().int().nonnegative(),
      mode: z.enum(['upcoming', 'available', 'hidden']),
      url: z.string().trim().min(1).max(512).nullable(),
    })
    .strict();
  app.put(
    '/api/games/:slug/landing/stores',
    { bodyLimit: 2048, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } },
    async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      const slug = await memberSlug(request, reply);
      if (!slug) return reply;
      const user = request.user!;
      const writer = storeLinkWriter(request);
      if (
        !writer ||
        user.tier === 'blocked' ||
        user.uid.startsWith('bot:') ||
        !(await canActOnSlug(store, slug, user.uid, 'publish')) ||
        !(await store.getLandingPagesConfig())?.pages[slug]
      )
        return reply.code(403).send({ error: 'not allowed' });
      const parsed = change.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: 'invalid settings' });
      const { store: market, revision, mode, url: input } = parsed.data;
      const url = input ? storeProductUrl(market, input) : null;
      if ((input && !url) || (mode === 'hidden' && url) || (mode === 'available' && !url))
        return reply.code(400).send({ error: 'invalid product' });
      const key = releaseKey({ slug, store: market });
      // The app confirms with a fresh sign-in before players can be sent to an address that
      // was not approved before (a new address, or "available" with one). Hiding a listing,
      // "upcoming" without an address and the approved address need none; the web is
      // unchanged. Either way the address still waits for the operator's approval.
      if (writer === 'app' && url && url !== (await store.releaseAlerts.listing(key)).url) {
        const stepUp = app.stepUp;
        if (!stepUp) return reply.code(403).send({ error: 'not allowed' });
        const gate = stepUp.gate('game.store_link', () => slug, { always: true, late: true });
        if (!(await gate.consume(request, reply, slug))) return reply;
      }
      const next = await store.releaseAlerts.updateListing(key, {
        action: 'edit',
        by: user.uid,
        at: Date.now(),
        revision,
        mode,
        url,
        ...(writer === 'app' ? { via: 'app' as const } : {}),
      });
      if (!next) return reply.code(409).send({ error: 'listing changed, locked or in use' });
      options.invalidateStores?.(slug);
      return reply.send(next);
    },
  );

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
