import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { DRAFT_PLAY_HEADER, LATE_DOCUMENT_LENGTH_HEADER, LATE_IMAGES_TYPE } from '@gamedevpl/contract';
import { splitLateImages } from './late-images.js';
import { CredentialLeakError, EmptyProjectError, ProjectTooLargeError } from '../platform/assemble.js';
import { SnapshotIncompleteError, SnapshotUnavailableError, type GameSnapshotReader } from './game-snapshot.js';
import { isRateLimited } from '../platform/ip-rate-limit.js';
import type { GitHubClient } from './github-client.js';
import type { CatalogRoutesHandle } from './catalog-routes.js';
import type { DraftPreviewRoutesHandle } from '../delivery/draft-preview-routes.js';
import type { Store } from '../platform/store.js';
import { createOwnShellApproval } from './own-shell.js';
import { createAssembledGameCache, type CachedAssembledGame } from './assembled-game-cache.js';

// Bounded by the revocation window: the promotional list refreshes each minute.
export const PUBLISHED_GAME_CACHE_CONTROL = 'public, max-age=60';

export interface GamePlayRouteOptions {
  store?: Store;
  githubClient: GitHubClient | null;
  snapshotReader?: GameSnapshotReader | null;
  now: () => number;
  catalog: Pick<CatalogRoutesHandle, 'storePublishedGame' | 'isSlugPublished' | 'readSnapshotGame'>;
  draftPreview: Pick<DraftPreviewRoutesHandle, 'canPlayDraft' | 'replyWithDraft'> &
    Partial<Pick<DraftPreviewRoutesHandle, 'playLinkGrant'>>;
  // True when the beta wall admits sessionless play of this slug.
  playableWithoutSession?: (slug: string) => Promise<boolean>;
  maxGamesPerWindow?: number;
  gamesRateLimitWindowMs?: number;
}

export interface GamePlayRouteHandle {
  invalidateGameCache(slug: string): void;
}

// Serves a published game by slug, or the creator's own draft.
export async function registerGamePlayRoute(
  app: FastifyInstance,
  options: GamePlayRouteOptions,
): Promise<GamePlayRouteHandle> {
  const { githubClient, snapshotReader, now, catalog, draftPreview } = options;
  const playableWithoutSession = options.playableWithoutSession ?? (async () => false);
  const maxGamesPerWindow = options.maxGamesPerWindow ?? 60;
  const gamesRateLimitWindowMs = options.gamesRateLimitWindowMs ?? 60 * 1000;

  // Byte+entry LRU so 24 MiB documents cannot fill RAM.
  const gameCache = createAssembledGameCache();
  const gamesByIp = new Map<string, number[]>();
  const ownShellApproved = createOwnShellApproval({ store: options.store, now });
  const artifactVersions = new WeakMap<CachedAssembledGame, string>();

  function addVary(reply: FastifyReply, name: string): void {
    const vary = reply.getHeader('vary');
    reply.header('vary', vary ? `${String(vary)}, ${name}` : name);
  }

  // Drafts never pass here; only published games get widened.
  async function sendPublished(request: FastifyRequest, reply: FastifyReply, value: CachedAssembledGame) {
    if (await playableWithoutSession(value.slug)) {
      // No edge copy may answer a read carrying a play-link grant.
      addVary(reply, DRAFT_PLAY_HEADER);
      reply.header('cache-control', PUBLISHED_GAME_CACHE_CONTROL);
    }
    addVary(reply, 'accept');
    const artifactVersion = artifactVersions.get(value) ?? createHash('sha256').update(value.html).digest('hex');
    artifactVersions.set(value, artifactVersion);
    const { ownShell, ...game } = value;
    // Checked per response: a withdrawal must not wait for the game cache.
    const approved = ownShell === true && (await ownShellApproved(value.slug));
    const body = { ...game, ...(approved ? { ownShell } : {}), artifactVersion };
    const split = request.headers.accept?.includes(LATE_IMAGES_TYPE) ? splitLateImages(value.html) : null;
    if (!split) return reply.send(body);
    // One response keeps the document and its images the same version.
    const first = `${JSON.stringify({ ...body, html: split.html })}\n`;
    const lines = split.images.map(([name, src]) => `${JSON.stringify({ name, src })}\n`);
    return reply
      .type(LATE_IMAGES_TYPE)
      .header(LATE_DOCUMENT_LENGTH_HEADER, Buffer.byteLength(first))
      .send(first + lines.join(''));
  }

  // Same sandboxed, opaque-origin trust model as the preview endpoint.
  app.get('/api/games/:slug', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!githubClient) {
      return reply.status(503).send({ error: 'games are not configured' });
    }

    const slug = z.string().parse((request.params as { slug?: string }).slug);
    const currentTime = now();
    if (isRateLimited(gamesByIp, request.clientIp, currentTime, maxGamesPerWindow, gamesRateLimitWindowMs)) {
      return reply.status(429).send({ error: 'too many game requests, please try again later' });
    }

    // A sessionless play link pins its draft, even over published.
    const linked = request.user ? null : await draftPreview.playLinkGrant?.(request, slug);
    if (linked) return draftPreview.replyWithDraft(request, reply.header('cache-control', 'private, no-store'), linked);

    const cached = gameCache.get(slug, currentTime);
    if (cached) {
      return sendPublished(request, reply, cached);
    }

    try {
      // Store-published first: delivered games are never committed to the repo.
      const stored = await catalog.storePublishedGame(slug);
      if (stored) {
        gameCache.set(slug, stored, currentTime);
        return sendPublished(request, reply, stored);
      }

      if (!(await catalog.isSlugPublished(slug))) {
        // One permalink for a game's whole life — draft or published.

        // Checked outside gameCache — a draft must never get cached under it.
        const grant = await draftPreview.canPlayDraft(request, slug);
        // The grant names its version; a later delivery does not ride it.
        if (grant) return draftPreview.replyWithDraft(request, reply, grant);
        return reply.status(404).send({ error: 'game not found' });
      }

      // Repo-lane games are served only from the baked snapshot.
      if (!snapshotReader) {
        throw new SnapshotUnavailableError('no games snapshot is configured');
      }
      const snapshotGame = await catalog.readSnapshotGame(slug);
      if (!snapshotGame) {
        throw new SnapshotIncompleteError(`published game "${slug}" is missing from the snapshot`);
      }
      gameCache.set(slug, snapshotGame, currentTime);
      return sendPublished(request, reply, snapshotGame);
    } catch (error) {
      if (error instanceof SnapshotUnavailableError) {
        request.log.error({ err: error, slug }, 'snapshot game unavailable');
        return reply.status(503).send({ error: 'game snapshot unavailable' });
      }
      if (error instanceof SnapshotIncompleteError) {
        request.log.error({ err: error, slug }, 'snapshot game incomplete');
        return reply.status(502).send({
          error: 'game snapshot incomplete',
          detail: error.message.replace(/\s+/g, ' ').trim().slice(0, 240),
        });
      }
      if (
        error instanceof EmptyProjectError ||
        error instanceof ProjectTooLargeError ||
        error instanceof CredentialLeakError
      ) {
        request.log.warn({ err: error, slug }, 'published game failed hygiene checks');
        return reply.status(422).send({ error: 'this game could not be served' });
      }
      request.log.error({ err: error, slug }, 'failed to serve game');
      return reply.status(502).send({ error: 'failed to load game' });
    }
  });

  return {
    invalidateGameCache(slug: string): void {
      gameCache.invalidate(slug);
    },
  };
}
