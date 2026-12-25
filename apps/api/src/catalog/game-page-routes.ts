import type { GameSnapshotReader } from './game-snapshot.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  PLATFORM_HANDLE,
  profileBylineName,
  toPublicCreatorProfile,
  type PublicCreatorProfile,
} from '../platform/creator-profile.js';
import { catalogEntryFromSpec, type CatalogGameEntry, type GitHubClient } from './github-client.js';
import {
  extractManifestDescription,
  extractSpecDescription,
  resolveGamePageDescriptions,
  type LocalizedGameDescription,
} from './game-page-description.js';
import type { GamesStore } from '../delivery/games-store.js';
import type { Store } from '../platform/store.js';
import { isPublished } from '../platform/publication-state.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import { isPublishedEntry, type GamePublisherIdentity } from '@gamedevpl/contract';
import { landingFiles, storedLanding, repoLanding, type LandingMetadata } from './game-landing-images.js';
import { registerGameLandingRoute } from './game-landing-route.js';
import { parseGamePublisher } from './game-publisher.js';

export { extractManifestDescription, extractSpecDescription, type LocalizedGameDescription };

// Public metadata and attribution. Playing requires a separately gated request.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SlugParamsSchema = z.object({ slug: z.string().trim().min(1).max(64) });

export interface GamePageResponse {
  entry: CatalogGameEntry;
  creator: PublicCreatorProfile | null;
  /** The game lives under the platform handle, with no creator profile to link. */
  platformAuthored: boolean;
  /** First prose paragraph from SPEC.md, flattened for compact player-facing copy. */
  description: string | null;
  localizedDescription?: LocalizedGameDescription;
  /** Legal publisher declared in GAME.json, as on the play page. */
  publisher?: GamePublisherIdentity;
  // Operator-approved custom landing; version is its sha256.
  landing?: LandingMetadata;
}

export interface GamePageRoutesOptions {
  issueLandingTicket?: (slug: string) => string;
  releaseFiles?: GameSnapshotReader['releaseFiles'];
  store: Store;
  gamesStore?: GamesStore | null;
  getRepoPublishedCatalogEntry?: (slug: string) => Promise<CatalogGameEntry | null>;
  githubClient?: GitHubClient | null;
  publishedRef?: string;
  now?: () => number;
  cacheTtlMs?: number;
  // Dev override; by default LANDING.html comes from the published sources.
  readPublishedLanding?: (slug: string) => Promise<string | null>;
}

export interface GamePageRoutesHandle {
  shareLanding: (slug: string, version?: string) => Promise<{ og?: string } | undefined>;
  // Drops the cached page for `slug`, e.g. after a transfer.
  invalidateGameCache: (slug: string) => void;
}

export async function registerGamePageRoutes(
  app: FastifyInstance,
  options: GamePageRoutesOptions,
): Promise<GamePageRoutesHandle> {
  const { store, gamesStore, getRepoPublishedCatalogEntry, githubClient } = options;
  const publishedRef = options.publishedRef ?? 'main';
  const pageFiles = async (slug: string) =>
    (await options.releaseFiles?.(slug)) ??
    (githubClient ? (path: string) => githubClient.getGameFile(publishedRef, slug, path) : undefined);
  const now = options.now ?? Date.now;
  const cacheTtlMs = options.cacheTtlMs ?? 60_000;
  const cache = new Map<string, { value: GamePageResponse; expiresAt: number }>();

  async function cachedGamePage(slug: string): Promise<GamePageResponse | null> {
    const cached = cache.get(slug);
    if (cached && cached.expiresAt > now()) return cached.value;
    const body = await buildGamePage(slug);
    if (!body) return null;
    if (cache.size >= 500) cache.clear();
    cache.set(slug, { value: body, expiresAt: now() + cacheTtlMs });
    return body;
  }

  app.get('/api/games/:slug/page', async (request, reply) => {
    const params = SlugParamsSchema.safeParse(request.params);
    if (!params.success || !SLUG_PATTERN.test(params.data.slug)) {
      return reply.status(400).send({ error: 'invalid slug' });
    }
    const slug = params.data.slug;

    try {
      const body = await cachedGamePage(slug);
      if (!body) return reply.status(404).send({ error: 'not_found' });
      const landing = await landings.approvedLanding(slug);
      if (!landing) return reply.send(body);
      reply.header('Cache-Control', 'private, no-store');
      return reply.send({ ...body, landing, landingTicket: options.issueLandingTicket?.(slug) });
    } catch (error) {
      request.log.error({ err: error, slug }, 'failed to build game page');
      return reply.status(502).send({ error: 'failed to load game page' });
    }
  });

  const files = gamesStore ? landingFiles(gamesStore) : null;
  const landings = registerGameLandingRoute(app, {
    store,
    gamesStore,
    ttlMs: cacheTtlMs,
    now,
    readPublishedLanding: options.readPublishedLanding ?? readPublishedLanding,
    pageHandle: async (slug) => {
      const page = await cachedGamePage(slug);
      return page?.creator?.handle ?? page?.entry.creatorHandle ?? null;
    },
  });

  // The published version's LANDING.html, store lane first, like the page itself.
  async function readPublishedLanding(slug: string) {
    if (!(await cachedGamePage(slug))) return null;
    const record = await store.getPublication(slug);
    if (isPublished(record) && gamesStore && files)
      return storedLanding(gamesStore, slug, record.currentVersion, files);
    const read = await pageFiles(slug);
    return read ? repoLanding(read) : null;
  }

  async function buildGamePage(slug: string): Promise<GamePageResponse | null> {
    const repoEntry = getRepoPublishedCatalogEntry ? await getRepoPublishedCatalogEntry(slug) : null;
    const storePublished = await store.getPublication(slug).then((record) => (isPublished(record) ? record : null));
    if (!repoEntry && !storePublished) return null;
    if (repoEntry && !isPublishedEntry(repoEntry) && !storePublished) return null;

    // Canonical access, not the publishing submission's stale ownerUid.
    const access = await resolveGameAccess(store, slug);
    const erased = access.owner.kind === 'platform' && access.owner.reason === 'owner_deleted';
    const owner = access.owner.kind === 'creator' ? await store.getUser(access.owner.uid) : null;
    const creator = owner ? toPublicCreatorProfile(owner) : null;
    // An owner with no handle must not inherit the old attribution.
    const noAttribution = erased || (access.source === 'canonical' && access.owner.kind === 'creator' && !creator);

    let specMd: string | null = null;
    let gameJson: string | null = null;
    let entry: CatalogGameEntry | null = repoEntry;

    if (storePublished && gamesStore) {
      const version = storePublished.currentVersion;
      const [storeSpec, storeGameJson, mediaMetadata] = await Promise.all([
        gamesStore.getSourceFile(slug, version, 'SPEC.md'),
        gamesStore.getSourceFile(slug, version, 'GAME.json'),
        gamesStore.getDerivedArtifact(slug, version, 'media/metadata.json'),
      ]);
      specMd = storeSpec;
      gameJson = storeGameJson;
      if (!entry && storeSpec) {
        entry = catalogEntryFromSpec(slug, storeSpec, (name) =>
          name === 'media/metadata.json' && mediaMetadata ? mediaMetadata.toString('utf8') : null,
        );
      }
    }

    if (repoEntry && !specMd) {
      const read = await pageFiles(slug);
      if (read) [specMd, gameJson] = await Promise.all([read('SPEC.md'), gameJson ?? read('GAME.json')]);
    }

    if (!entry) return null;

    const resolvedHandle = noAttribution
      ? PLATFORM_HANDLE
      : (creator?.handle ?? entry.creatorHandle ?? PLATFORM_HANDLE);
    const platformAuthored = resolvedHandle === PLATFORM_HANDLE;
    const publisher = parseGamePublisher(gameJson);

    return {
      entry: {
        ...entry,
        status: 'published',
        submittedBy: noAttribution ? 'gamedev-platform' : creator ? profileBylineName(creator) : entry.submittedBy,
        creatorHandle: resolvedHandle,
      },
      creator,
      platformAuthored,
      ...resolveGamePageDescriptions(specMd, gameJson),
      ...(publisher ? { publisher } : {}),
    };
  }

  return {
    shareLanding: async (slug, version) => {
      if (!version || !files || options.readPublishedLanding) return landings.approvedLanding(slug);
      return (await landings.isAllowed(slug)) ? files(slug, version) : undefined;
    },
    invalidateGameCache: (slug) => {
      cache.delete(slug);
      landings.forget(slug);
    },
  };
}
