import { gunzipSync } from 'node:zlib';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DEFAULT_SIGNED_URL_TTL_SECONDS, type GcsObjectStore } from '../delivery/gcs-sign.js';
import { KitRegistryError, parseKitRegistry, parseKitSidecar } from '../platform/kit-registry.js';
import { codeSurfaceEnabled } from './code-surface.js';
import { gameLiveness, type RepoPublishedSlugs } from './game-liveness.js';
import { collapseJobsToOwnerGames, MAX_OWNER_GAMES, pageOwnerGames, type OwnerGame } from './owner-games.js';
import { observeShelf } from './shelf-shadow.js';
import { loadShelfRecords, readOwnerShelfRecords } from './studio-shelf-records.js';
import { shelfVerifySamplerFor } from './shelf-source.js';
import { createShelfGlances } from './studio-shelf-glances.js';
import { shelfReadsFromDocument } from '../platform/shelf-reads-env.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import { viewerRoleOnGame } from '../platform/game-access-permissions.js';
import { readStudioHealthCached, studioHealthKey } from './studio-health-cache.js';
import { scanOwnedSlugs, spendStudioHealthScan, StudioHealthBudgetError } from './studio-health-scan.js';
import { readTarEntries, type TarEntry } from '../platform/tar.js';
import { hydrateRecentBuildSummaries } from '../platform/build-changelog.js';
import type {
  RecentBuild,
  StudioBuildsResponse,
  StudioGame,
  StudioGamesResponse,
  StudioHealthResponse,
  StudioScorecard,
  StudioScorecardsResponse,
} from '@gamedevpl/contract';
import { recentPartitions, summarizeGameHealth } from '../platform/telemetry-health.js';

export type CreatorStudioGame = StudioGame;
export type CreatorHealthResponse = StudioHealthResponse;
export type CreatorScorecardSummary = StudioScorecard;
export type CreatorScorecardsResponse = StudioScorecardsResponse;
export type CreatorStudioGamesResponse = StudioGamesResponse;
export type CreatorBuildsResponse = StudioBuildsResponse;
import { composeWorkspaceArchive, WorkspaceCompositionError } from '../platform/workspace-archive.js';
import { listAuthorizedRoundsForSlug } from '../platform/slug-ownership.js';
import { buildSpecStub } from './spec-stub.js';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { normalizeLocale } from '../platform/translate.js';
import { isPublished } from '../platform/publication-state.js';
import { isActiveBuildRound, resolveJobState } from './job-state.js';

// Active rounds typecheck their pin. A closed round uses current.
function typecheckKitRef(record: SubmissionRecord, current: string): string {
  const pinned = record.roundKitEngineRef ?? '';
  const state = resolveJobState(record) ?? 'queued';
  if (/^[a-f0-9]{7,64}$/i.test(pinned) && isActiveBuildRound({ state, transitions: record.transitions })) {
    return pinned;
  }
  return current;
}

// Studio reads remain scoped to the signed-in creator.

const MAX_DAYS = 30;
const DEFAULT_DAYS = 7;

const QuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(MAX_DAYS).optional(),
});

const ShelfQuerySchema = z.object({
  game: z.string().trim().min(1).max(512).optional(),
  after: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|\d{16}$/)
    .optional(),
});

/** Cursor follows the same timestamp and numeric job-id order as the collapsed shelf. */
function pageStudioShelf(games: readonly OwnerGame[], after?: string) {
  const cursor = ({ tip }: OwnerGame) => `${tip.createdAt}|${String(tip.jobId).padStart(16, '0')}`;
  const start = after ? games.findIndex((game) => cursor(game) < after) : 0;
  const shelf = start < 0 ? [] : games.slice(start, start + MAX_OWNER_GAMES);
  const nextCursor = start >= 0 && start + shelf.length < games.length ? cursor(shelf[shelf.length - 1]!) : null;
  return { shelf, nextCursor };
}

export interface CreatorStudioRoutesOptions {
  store: Store;
  repoPublishedSlugs?: RepoPublishedSlugs | null;
  /** Read manifests to learn which games ship an editor definition (EditorKit). */
  gamesStore?: GamesStore;
  /** Mints status tokens so the studio can deep-link into the build page. */
  mintStatusToken?: (jobId: number) => string;
  /** Reads the workspace scaffold and signs the kit URL the scaffold fetches. */
  objectStore?: GcsObjectStore;
  now?: () => number;
  // N1: agent-surface's presence vocabulary, injected rather than imported.
  isPresenceEventText: (text: string, createdAt?: string) => boolean;
  // N1: delivery's own manifest mapping, injected the same way.
  toRecentBuilds: (manifests: readonly VersionManifest[]) => RecentBuild[];
}

/** Ceiling on the scaffold we will unpack — it is a handful of text files, not a kit. */
const MAX_SCAFFOLD_BYTES = 1024 * 1024;

export async function registerCreatorStudioRoutes(
  app: FastifyInstance,
  options: CreatorStudioRoutesOptions,
): Promise<void> {
  const { store } = options;
  const now = options.now ?? Date.now;
  const shelfGlances = createShelfGlances(store, options.gamesStore);
  // Per process: a restart re-verifies, same rule the sweep cadence follows.

  function requireUser(
    request: { user?: { uid: string; tier?: string } | null },
    reply: {
      status: (code: number) => { send: (body: unknown) => unknown };
    },
  ): boolean {
    if (!request.user) {
      reply.status(401).send({ error: 'authentication required' });
      return false;
    }
    if (request.user.tier === 'blocked') {
      reply.status(403).send({ error: 'account is blocked' });
      return false;
    }
    return true;
  }

  function studioShelf(request: FastifyRequest, requested?: string) {
    const uid = request.user!.uid;
    const observe = observeShelf({ store, log: request.log }, uid);
    const read = { fromDocument: shelfReadsFromDocument(), verify: shelfVerifySamplerFor(app) };
    return requested && options.mintStatusToken
      ? loadShelfRecords(store, uid, requested, options.mintStatusToken, observe, read)
      : readOwnerShelfRecords(store, uid, observe, read);
  }

  app.get('/api/me/studio', async (request, reply) => {
    if (!requireUser(request, reply)) return reply;
    if (!options.mintStatusToken) {
      return reply.status(503).send({ error: 'submissions are not configured' });
    }

    const parsed = ShelfQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid query' });
    }

    const records = await studioShelf(request, parsed.data.game);
    const collapsed = collapseJobsToOwnerGames(records, 'shelf');
    const total = collapsed.length;
    const { shelf, nextCursor } = pageStudioShelf(collapsed, parsed.data.after);

    // A profile deep link must keep working even when its game has fallen below the
    // 50-row shelf. Resolve only against this creator's records, then append the
    // collapsed tip for that game so legacy capability-token URLs keep working too.
    const requested = parsed.data.game;
    if (requested && !parsed.data.after) {
      const addressedRecord = records.find(
        (record) => record.slug === requested || options.mintStatusToken!(record.jobId) === requested,
      );
      const addressedGame = addressedRecord
        ? collapsed.find(({ tip }) =>
            addressedRecord.slug ? tip.slug === addressedRecord.slug : tip.jobId === addressedRecord.jobId,
          )
        : undefined;
      if (addressedGame && !shelf.includes(addressedGame)) shelf.push(addressedGame);
    }

    // previewVersion first, deliveredVersion as fallback (same order as get_sources)
    // — not gated on publish or the gate outcome, so mid-round iteration counts too.
    // One manifest read per game, best-effort: a failed read only costs the Edit pill.
    const editableSlugs = new Set<string>();
    if (options.gamesStore) {
      await Promise.all(
        shelf
          .filter(({ tip }) => tip.slug && (tip.previewVersion || tip.deliveredVersion))
          .map(async ({ tip }) => {
            const version = (tip.previewVersion ?? tip.deliveredVersion) as string;
            const manifest = await options.gamesStore!.getManifest(tip.slug as string, version).catch(() => null);
            if (manifest?.sourceFiles.includes('EDITOR.json')) editableSlugs.add(tip.slug as string);
          }),
      );
    }

    // Keep publication history; resolve liveness through the current lane.
    const notLiveSlugs = new Set<string>();
    const publishedVersions = new Map<string, string>();
    await Promise.all(
      shelf
        .filter(({ tip, catalogPublishedAt }) => tip.slug && (tip.publishedAt || catalogPublishedAt))
        .map(async ({ tip }) => {
          const slug = tip.slug as string;
          const publication = await gameLiveness(store, slug, options.repoPublishedSlugs ?? null);
          if (!publication.live) notLiveSlugs.add(slug);
          if (publication.publishedVersion) publishedVersions.set(slug, publication.publishedVersion);
        }),
    );

    const uid = request.user!.uid;
    const slugs = [...new Set(shelf.map(({ tip }) => tip.slug).filter((slug): slug is string => Boolean(slug)))];
    const accessEntries = await Promise.all(
      slugs.map(async (slug) => [slug, await resolveGameAccess(store, slug)] as const),
    );
    const accessBySlug = new Map(accessEntries);
    const ownerUids = [
      ...new Set(
        [...accessBySlug.values()].flatMap((access) => (access.owner.kind === 'creator' ? [access.owner.uid] : [])),
      ),
    ];
    const ownerUsers = await Promise.all(ownerUids.map((ownerUid) => store.getUser(ownerUid)));
    const ownerNameByUid = new Map(
      ownerUids.map((ownerUid, index) => {
        const user = ownerUsers[index];
        return [ownerUid, user?.profileName?.trim() || user?.handle || 'a creator'] as const;
      }),
    );

    const glances = await shelfGlances(shelf.map(({ tip }) => tip));
    const games: CreatorStudioGame[] = shelf.map(({ tip, catalogPublishedAt, draftShared }) => {
      const access = tip.slug ? accessBySlug.get(tip.slug) : undefined;
      const viewerRole = access ? viewerRoleOnGame(access, uid) : 'owner';
      const ownerUid = access?.owner.kind === 'creator' ? access.owner.uid : null;
      const activityCandidates = [tip.lastAgentSignalAt, tip.stateSince, tip.createdAt].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      );
      const lastActivityAt = activityCandidates.sort().at(-1);
      return {
        token: options.mintStatusToken!(tip.jobId),
        title: tip.title,
        createdAt: tip.createdAt,
        // Prefer `lastStatus` (kept current on every derivation, and written at publish)
        // over `lastNotifiedStatus` (only moves when a notification fires — `in_review`
        // shares an event with `building`, so the studio would otherwise keep saying
        // "building" for a game waiting on review, or for one that just went live).
        lastKnownStatus: tip.lastStatus ?? tip.lastNotifiedStatus ?? null,
        ...(lastActivityAt ? { lastActivityAt } : {}),
        ...(tip.slug ? { slug: tip.slug } : {}),
        ...(tip.publishedAt ? { publishedAt: tip.publishedAt } : {}),
        ...(catalogPublishedAt ? { livePublishedAt: catalogPublishedAt } : {}),
        ...(tip.slug && publishedVersions.has(tip.slug) ? { publishedVersion: publishedVersions.get(tip.slug) } : {}),
        ...(tip.slug && notLiveSlugs.has(tip.slug) ? { live: false as const } : {}),
        ...(draftShared ? { draftShared: true } : {}),
        ...(tip.slug && editableSlugs.has(tip.slug) ? { editable: true } : {}),
        ...(codeSurfaceEnabled() ? { codeSurface: true } : {}),
        ...(viewerRole ? { viewerRole } : {}),
        ...glances.get(tip.jobId),
        ...(viewerRole === 'editor' && ownerUid ? { ownerProfileName: ownerNameByUid.get(ownerUid) } : {}),
      };
    });

    return reply.send({
      games,
      truncated: Boolean(nextCursor || parsed.data.after),
      totalGames: total,
      nextCursor: games.length < total ? nextCursor : null,
    });
  });

  /**
   * Per-game play health for the creator's own published slugs only.
   *
   * Same aggregator as the operator view — one definition of "sessions / bounces /
   * stalls" — filtered to games this uid owns and has published. Draft-only slugs
   * are playable via share links but are not yet "live" funnel subjects, so they
   * stay out of the scorecard.
   */
  app.get(
    '/api/me/studio/health',
    // Abuse backstop only; the scan budget below is the real cost limit.
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;

      const parsed = QuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid query' });
      }

      const records = await studioShelf(request);
      const { games: published, truncated: gamesTruncated, total } = pageOwnerGames(records, 'published');
      const slugs = published.map(({ tip }) => tip.slug).filter((slug): slug is string => Boolean(slug));

      if (slugs.length === 0) {
        const body: CreatorHealthResponse = {
          days: [],
          truncated: false,
          gamesTruncated: gamesTruncated,
          totalGames: total,
          games: [],
        };
        return reply.send(body);
      }

      const requested = recentPartitions(parsed.data.days ?? DEFAULT_DAYS, now());
      // The shelf above stays live; only the scan is windowed. It is days x slugs
      // queries, and an empty day still bills a read, so it is the whole cost here.
      const window = await readStudioHealthCached(
        store,
        studioHealthKey(request.user!.uid, slugs, requested),
        async () => {
          await spendStudioHealthScan(store, request.user!.uid, now());
          const { events, scanned, truncated } = await scanOwnedSlugs(store, slugs, requested);
          const owned = new Set(slugs);
          return {
            days: scanned,
            truncated,
            games: summarizeGameHealth(events).filter((game) => owned.has(game.slug)),
          };
        },
        now,
      ).catch((error: unknown) => {
        if (!(error instanceof StudioHealthBudgetError)) throw error;
        void reply.header('retry-after', String(error.retryAfterSeconds));
        return null;
      });
      if (!window) return reply.status(429).send({ error: 'health scan budget exhausted, retry later' });

      const body: CreatorHealthResponse = {
        days: window.days,
        truncated: window.truncated,
        gamesTruncated,
        totalGames: total,
        games: window.games,
      };
      return reply.send(body);
    },
  );

  /**
   * Votes and feedback themes for the creator's own published games.
   *
   * The third of IL-2's exit questions — "what do they say" — which the health route above
   * cannot answer at any window size, because votes, feedback and themes are not derived
   * from play events at all. Reads the scorecards the nightly sweep already wrote: cheap
   * (one document per game), and it means the studio and the weekly digest cannot report
   * different numbers, since both read the same document.
   *
   * A game with no scorecard is simply absent from the list rather than present with
   * zeros — it has not been measured, which is not the same as having been measured as
   * nothing.
   */
  app.get('/api/me/studio/scorecards', async (request, reply) => {
    if (!requireUser(request, reply)) return reply;

    const records = await studioShelf(request);
    const { games: published, truncated, total } = pageOwnerGames(records, 'published');
    const slugs = published.map(({ tip }) => tip.slug).filter((slug): slug is string => Boolean(slug));

    const cards = await Promise.all(slugs.map((slug) => store.getScorecard(slug)));
    const scorecards: CreatorScorecardSummary[] = cards
      .filter((card): card is NonNullable<typeof card> => card !== null)
      .map((card) => ({
        slug: card.slug,
        computedAt: card.computedAt,
        windowDays: card.window.days.length,
        truncated: card.window.truncated,
        votes: card.votes,
        feedbackCount: card.feedback.count,
        untrustedThemes: card.untrusted.feedbackThemes ?? [],
      }));

    const body: CreatorScorecardsResponse = { scorecards, truncated, totalGames: total };
    return reply.send(body);
  });

  const BuildsQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
    locale: z.string().trim().max(10).optional(),
  });

  // List build history for an owned game.
  app.get<{ Params: { slug: string } }>('/api/me/studio/games/:slug/builds', async (request, reply) => {
    if (!requireUser(request, reply)) return reply;
    if (!options.gamesStore?.listVersions) {
      return reply.status(503).send({ error: 'games store is not configured' });
    }

    const slug = request.params.slug;
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) {
      return reply.status(400).send({ error: 'invalid slug' });
    }

    // One game's rounds, not the owner's whole shelf.
    const rounds = await listAuthorizedRoundsForSlug(store, request.user!.uid, slug);
    if (rounds.length === 0) {
      return reply.status(404).send({ error: 'no such game' });
    }

    const parsed = BuildsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid query' });
    }

    const limit = parsed.data.limit ?? 50;
    const offset = parsed.data.offset ?? 0;
    const allVersions = await options.gamesStore.listVersions(slug, { limit: offset + limit });
    const pagedVersions = allVersions.slice(offset, offset + limit);
    const totalCount = options.gamesStore.countVersions
      ? await options.gamesStore.countVersions(slug)
      : allVersions.length;
    const locale = normalizeLocale(parsed.data.locale ?? rounds[0]?.locale);

    const body: CreatorBuildsResponse = {
      builds: await hydrateRecentBuildSummaries({
        builds: options.toRecentBuilds(pagedVersions),
        ...(locale ? { locale } : {}),
        loadEvents: (jobId) => store.listBuildEvents(jobId, { limit: 20 }),
        isPresenceEventText: options.isPresenceEventText,
      }),
      totalCount,
    };
    return reply.send(body);
  });

  /**
   * A working copy of the creator's own game, for creators who would rather use their
   * own IDE than the Studio's agent flow.
   *
   * This is a checkout, not a handover: the archive is sources plus the scaffold that
   * fetches the toolchain and explains how to deliver back, and the game keeps its home
   * here. Nothing about the round trip changes — the creator's agent still opens a round
   * and calls `submit_sources`, the site's gate still rebuilds against its own pinned
   * engine, and a human still publishes. See `workspace-archive.ts` for what is in the
   * archive and why GameKit is not.
   *
   * Ownership is the same `ownerUid` + `slug` attribution the rest of this file uses, so
   * a slug the caller did not commission 404s rather than 403s — a creator has no reason
   * to learn which other slugs exist.
   */
  app.get<{ Params: { slug: string } }>(
    '/api/me/studio/games/:slug/workspace',
    // The most expensive read a signed-in creator can ask for: up to 200 source-object
    // reads, the registry and scaffold on top, and a gzip held in memory. The rate-limit
    // plugin is registered with `global: false`, so a route that says nothing has no
    // ceiling at all. Generous against real use — nobody checks out a game 30 times an
    // hour — and bounded against a loop.
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      if (!options.gamesStore || !options.objectStore) {
        return reply.status(503).send({ error: 'workspace checkout is not configured on this deployment' });
      }

      const slug = request.params.slug;
      if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) {
        return reply.status(400).send({ error: 'invalid slug' });
      }

      const records = await listAuthorizedRoundsForSlug(store, request.user!.uid, slug);
      // Canceled rounds are excluded as well as abandoned ones, matching the shelf the
      // creator is looking at when they click this. A round the operator canceled can still
      // carry a preview or delivery, and it is newer than the job that published the live
      // game — so keeping it would hand back work that was rejected, and a delivery built on
      // it would overwrite what is live. That is the same hazard as picking a stale record,
      // reached from the other direction.
      const owned = records.filter((record) => !record.abandonedAt && record.state !== 'canceled');
      if (owned.length === 0) {
        return reply.status(404).send({ error: 'no such game' });
      }

      const kitOnly = (request.query as { kitOnly?: string }).kitOnly === 'true';
      // The query is newest-first already; then the live publication.
      const tip = owned[0];
      let version = tip.previewVersion ?? tip.deliveredVersion ?? null;
      if (!version) {
        const publication = await store.getPublication(slug);
        if (isPublished(publication)) version = publication.currentVersion;
      }
      if (!kitOnly && !version && (request.query as { allowUndelivered?: string }).allowUndelivered !== 'true') {
        return reply.status(409).send({
          error: 'nothing_delivered',
          message: 'this game has no delivered version yet — let the first build finish, then check it out',
        });
      }

      const manifest = version && !kitOnly ? await options.gamesStore.getManifest(slug, version) : { sourceFiles: [] };
      if (!manifest) {
        request.log.error({ slug, version }, 'workspace checkout: manifest missing for a version a job points at');
        return reply.status(502).send({ error: 'the delivered version could not be read back' });
      }

      const sources = await Promise.all(
        manifest.sourceFiles.map(async (path) => ({
          path,
          content: await options.gamesStore!.getSourceFile(slug, version!, path),
        })),
      );
      if (!version) sources.push({ path: 'SPEC.md', content: buildSpecStub(tip) });
      const missing = sources.filter((file) => file.content === null).map((file) => file.path);
      if (missing.length > 0) {
        request.log.error(
          { slug, version, missing },
          'workspace checkout: version is missing files its manifest lists',
        );
        return reply.status(502).send({ error: 'the delivered version could not be read back' });
      }

      try {
        const registryBody = await options.objectStore.readObject('kits/current.json');
        if (!registryBody) {
          return reply.status(503).send({
            error: 'kit_registry_missing',
            message: 'the Creator Kit registry is not published yet',
          });
        }
        const engineRef = parseKitRegistry(registryBody.toString('utf8')).current;

        const sidecarBody = await options.objectStore.readObject(`kits/${engineRef}.json`);
        const scaffoldBody = await options.objectStore.readObject(`workspaces/${engineRef}.tgz`);
        if (!sidecarBody || !scaffoldBody) {
          return reply.status(503).send({
            error: 'workspace_scaffold_missing',
            message: `no workspace scaffold published for engine ${engineRef}`,
          });
        }

        const lock = {
          slug,
          engineRef,
          kitUrl: await options.objectStore.signReadUrl(`kits/${engineRef}.tgz`, DEFAULT_SIGNED_URL_TTL_SECONDS),
          kitSha256: parseKitSidecar(sidecarBody.toString('utf8')).sha256,
          issuedAt: new Date(now()).toISOString(),
        };
        if (kitOnly) {
          return reply
            .header('cache-control', 'private, no-store')
            .send({ ...lock, typecheckEngineRef: typecheckKitRef(tip, engineRef) });
        }

        // Bounded at the gunzip, not only after it: `readTarEntries`' cap is on what it
        // retains, so an over-large or corrupt scaffold would already have been inflated
        // in full by the time that applied. The scaffold is our own artifact rather than
        // creator input, so this guards a mispublish rather than an attacker — but the
        // cost of being wrong about that is the API's memory, and the bound is one option.
        const scaffold: TarEntry[] = [];
        try {
          const unpacked = gunzipSync(scaffoldBody, { maxOutputLength: MAX_SCAFFOLD_BYTES });
          async function* once(): AsyncGenerator<Uint8Array> {
            yield unpacked;
          }
          for await (const item of readTarEntries(once(), { maxTotalBytes: MAX_SCAFFOLD_BYTES })) {
            scaffold.push(item);
          }
        } catch (error) {
          // Unreadable is the same class of problem as invalid, and gets the same answer:
          // a controlled 502 naming an operator problem, rather than a 500 that reads to
          // the creator as "the site is broken" and to us as an unhandled exception.
          throw new WorkspaceCompositionError(
            `workspace scaffold for engine ${engineRef} could not be read: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }

        const archive = composeWorkspaceArchive({
          slug,
          lock,
          scaffold,
          sources: sources as Array<{ path: string; content: string }>,
        });

        return (
          reply
            .header('content-type', 'application/gzip')
            .header('content-disposition', `attachment; filename="${slug}-workspace.tgz"`)
            // The signed kit URL inside makes every archive short-lived and per-creator.
            .header('cache-control', 'private, no-store')
            .send(archive)
        );
      } catch (error) {
        if (error instanceof KitRegistryError) {
          return reply.status(503).send({ error: error.code, message: error.message });
        }
        if (error instanceof WorkspaceCompositionError) {
          // A scaffold that fails its own invariants is an operator problem, not the
          // creator's: refuse rather than hand over an archive we cannot vouch for.
          request.log.error({ slug, err: error }, 'workspace checkout: refused to compose an archive');
          return reply.status(502).send({ error: 'the workspace could not be assembled' });
        }
        throw error;
      }
    },
  );
}
