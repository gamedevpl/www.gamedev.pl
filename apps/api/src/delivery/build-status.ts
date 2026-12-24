import { applyRoundStartSignal, attachAgentActivity, type ReadAgentActivity } from './status-agent-activity.js';
import { DREAM_SHOT_LABELS } from '../platform/dream-shots.js';
import type { BuilderKind } from '@gamedevpl/contract';
import { stripPlaytestContext } from '../platform/playtest-context.js';
import { detectStall, startedBefore, toSubmissionStatus } from '../creation/job-state.js';
import { lastMovementAt, statusPollFloorMs, stillBooting } from './status-poll-floor.js';
import { gateHoldStatus, type GateHeadroom } from '../platform/gate-hold.js';
import { dreamRunInProgress } from '../store/slices/dream-claim.js';
import { hydrateRecentBuildSummaries } from '../platform/build-changelog.js';
import { isStudioOrigin } from '../platform/store.js';
import { canActOnGame, canActOnSlug, canonicalCreatorOwnerUid } from '../platform/game-access-permissions.js';
import type { ManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import type { GamesStore } from './games-store.js';
import type {
  BuildEvent,
  BuildMediaItem,
  BuildPlayableItem,
  CreatorRevision,
  PriorRoundEntry,
  PriorRoundHistory,
  RecentBuild,
  SubmissionStatusResponse,
} from '../platform/submission-status.js';
import { receiptBuilds, finishReceiptStatus, refreshReceiptGateProgress } from './status-receipt-builds.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import type {
  BuildPreviewSummary,
  BuildShotSummary,
  CreatorMessageOrigin,
  Store,
  SubmissionRecord,
} from '../platform/store.js';

// 'studio_ack' displays exactly like 'studio' — only the backend tells them apart.

// Share link sees the red verdict, never the report.
function withoutGateReport(
  gate: NonNullable<SubmissionStatusResponse['previewGate']>,
): NonNullable<SubmissionStatusResponse['previewGate']> {
  const { report, ...rest } = gate;
  void report;
  return rest;
}

// Verdict is state; the changelog prose is not.
function withoutAuthoredDetail(build: RecentBuild): RecentBuild {
  const { summary, authorship, fileCount, report, frame, ...rest } = build;
  return rest;
}

// Newest stamp that means this round moved.
function sinceMovement(
  record: { stateSince?: string; createdAt: string },
  status: { lastAgentSignalAt?: string; events?: Array<{ createdAt: string }>; dreaming?: { since: string } },
  at: number,
): number {
  const movedAt = lastMovementAt([
    record.stateSince,
    status.lastAgentSignalAt,
    status.events?.[0]?.createdAt,
    record.createdAt,
  ]);
  // A running dream is live until it ends, however long it draws.
  return status.dreaming ? 0 : movedAt === undefined ? Number.NaN : at - movedAt;
}

export function revisionOriginOf(message: { origin?: CreatorMessageOrigin }): 'agent' | 'studio' | undefined {
  if (message.origin === 'agent') return 'agent';
  if (isStudioOrigin(message.origin)) return 'studio';
  return undefined;
}

export interface BuildStatusOptions {
  readAgentActivity?: ReadAgentActivity;
  store?: Store;
  gamesStore?: GamesStore;
  now: () => number;
  managedAvailabilityGate?: ManagedAvailabilityGate | null;
  gateRunGate?: GateHeadroom | null;
  // N1: injected so this module has no value-level agent-surface import.
  isPresenceEventText: (text: string, createdAt?: string) => boolean;
}

export interface BuildStatusAssembler {
  attachBuildEvents(
    status: SubmissionStatusResponse,
    jobId: number,
    locale: string,
    // Who is asking: prior rounds are private.
    viewerUid?: string,
  ): Promise<SubmissionStatusResponse>;
  // Drops the cached channel events for a job that just received one.
  invalidateEvents(jobId: number): void;
  // Drops previews/shots for a job whose media just changed.
  invalidateMedia(jobId: number): void;
}

function builderOf(record: SubmissionRecord | null | undefined): BuilderKind {
  return record?.builder ?? record?.defaultBuilder ?? 'platform';
}

// Assembles a status response's channel events, media, and prior-round history.
export function createBuildStatusAssembler(options: BuildStatusOptions): BuildStatusAssembler {
  const { store, gamesStore, now, managedAvailabilityGate, isPresenceEventText } = options;

  // Its own short cache, not the 60s status cache.
  const eventsCacheTtlMs = 5_000;
  // Writes invalidate it; outlast the CLI's 30s backoff.
  const mediaCacheTtlMs = 2 * 60_000;
  // Past the window, a count is asked before the page.
  const eventsProbeWindowMs = 5 * 60_000;
  const maxEventsShown = 20;
  interface CachedEvents {
    expiresAt: number;
    probeUntil: number;
    total: number;
    value: BuildEvent[];
  }
  const eventsCache = new Map<number, CachedEvents>();
  // Two pollers racing a miss share one read, not two.
  const eventsInFlight = new Map<number, Promise<BuildEvent[]>>();

  async function loadBuildEvents(jobId: number): Promise<BuildEvent[]> {
    if (!store) return [];
    const currentTime = now();
    const cached = eventsCache.get(jobId);
    if (cached && cached.expiresAt > currentTime) {
      return cached.value;
    }
    const running = eventsInFlight.get(jobId);
    if (running) return running;
    const loading = (async () => {
      // Append-only, so one count answers whether it moved.
      let counted: number | undefined;
      if (cached && cached.probeUntil > currentTime) {
        counted = await store.countBuildEvents(jobId);
        if (counted === cached.total) {
          cached.expiresAt = currentTime + eventsCacheTtlMs;
          return cached.value;
        }
      }
      const value = await store.listBuildEvents(jobId, { limit: maxEventsShown });
      // A page under the cap is the whole collection.
      const total = value.length < maxEventsShown ? value.length : (counted ?? (await store.countBuildEvents(jobId)));
      eventsCache.set(jobId, {
        value,
        total,
        expiresAt: currentTime + eventsCacheTtlMs,
        // Re-armed by a full read only, so a quiet watch refreshes.
        probeUntil: currentTime + eventsProbeWindowMs,
      });
      return value;
    })().finally(() => eventsInFlight.delete(jobId));
    eventsInFlight.set(jobId, loading);
    return loading;
  }

  // The channel prunes on write; only a little history is ever wanted.
  const maxPreviewsShown = 4;
  const previewsCache = new Map<number, { expiresAt: number; value: BuildPreviewSummary[] }>();
  const shotsCache = new Map<number, { expiresAt: number; value: BuildShotSummary[] }>();
  // Bumped by invalidateMedia; a read started before it must not write after.
  const mediaGeneration = new Map<number, number>();
  // Two pollers racing a miss share one read, not two.
  const previewsInFlight = new Map<number, Promise<BuildPreviewSummary[]>>();
  const shotsInFlight = new Map<number, Promise<BuildShotSummary[]>>();

  async function loadBuildPreviews(jobId: number): Promise<BuildPreviewSummary[]> {
    if (!store) return [];
    const currentTime = now();
    const cached = previewsCache.get(jobId);
    if (cached && cached.expiresAt > currentTime) {
      return cached.value;
    }
    const running = previewsInFlight.get(jobId);
    if (running) return running;
    const generation = mediaGeneration.get(jobId) ?? 0;
    const loading = store
      .listBuildPreviews(jobId, { limit: maxPreviewsShown })
      .then((value) => {
        if ((mediaGeneration.get(jobId) ?? 0) === generation) {
          previewsCache.set(jobId, { value, expiresAt: currentTime + mediaCacheTtlMs });
        }
        return value;
      })
      .finally(() => previewsInFlight.delete(jobId));
    previewsInFlight.set(jobId, loading);
    return loading;
  }

  const maxShotsShown = 12;

  async function loadBuildShots(jobId: number): Promise<BuildShotSummary[]> {
    if (!store) return [];
    const currentTime = now();
    const cached = shotsCache.get(jobId);
    if (cached && cached.expiresAt > currentTime) {
      return cached.value;
    }
    const running = shotsInFlight.get(jobId);
    if (running) return running;
    const generation = mediaGeneration.get(jobId) ?? 0;
    const loading = store
      .listBuildShots(jobId, { limit: maxShotsShown, excludeLabels: DREAM_SHOT_LABELS })
      .then((value) => {
        if ((mediaGeneration.get(jobId) ?? 0) === generation) {
          shotsCache.set(jobId, { value, expiresAt: currentTime + mediaCacheTtlMs });
        }
        return value;
      })
      .finally(() => shotsInFlight.delete(jobId));
    shotsInFlight.set(jobId, loading);
    return loading;
  }

  // Pictures of this build: the screenshots the agent pushed over the channel.
  async function buildMedia(jobId: number, locale: string): Promise<BuildMediaItem[]> {
    return [
      ...(await loadBuildShots(jobId)).map((shot): BuildMediaItem => {
        // Reader's own language when the agent sent one, else English.
        const caption = shot.locale === locale && shot.labelLocalized ? shot.labelLocalized : shot.label;
        return {
          source: 'channel',
          ref: shot.id,
          ...(caption ? { label: caption } : {}),
          createdAt: shot.createdAt,
        };
      }),
    ];
  }

  // Playable builds pushed over the channel, newest first.
  async function buildPlayables(jobId: number, locale: string): Promise<BuildPlayableItem[]> {
    return (await loadBuildPreviews(jobId)).map((preview): BuildPlayableItem => {
      const caption = preview.locale === locale && preview.labelLocalized ? preview.labelLocalized : preview.label;
      return {
        ref: preview.id,
        ...(preview.slug ? { slug: preview.slug } : {}),
        ...(caption ? { label: caption } : {}),
        ...(preview.origin ? { origin: preview.origin } : {}),
        createdAt: preview.createdAt,
      };
    });
  }

  // Pure: 3s-polled, picks only between strings already stored.
  function localizeRevisions(revisions: CreatorRevision[], locale: string): CreatorRevision[] {
    return revisions.map((revision) => {
      const text = revision.locale === locale && revision.textLocalized ? revision.textLocalized : revision.text;
      const resolved: CreatorRevision = { ...revision, text };
      delete resolved.textLocalized;
      delete resolved.locale;
      return resolved;
    });
  }

  function localizeEvents(events: BuildEvent[], locale: string): BuildEvent[] {
    return events.map((event) => {
      const text = event.locale === locale && event.textLocalized ? event.textLocalized : event.text;
      // The wire carries one resolved sentence — the client never has to pick.
      const resolved: BuildEvent = { ...event, text };
      delete resolved.textLocalized;
      delete resolved.locale;
      return resolved;
    });
  }

  // Siblings rarely change; outlast long interactive sessions and orphaned polling.
  const priorRoundsCacheTtlMs = 15 * 60_000;
  const maxPriorRounds = 6;
  const maxPriorEntriesPerRound = 10;
  const maxCachedPriorRounds = 100;
  const priorRoundsCache = new Map<string, { expiresAt: number; value: PriorRoundHistory[] }>();

  function rememberPriorRounds(cacheKey: string, entry: { expiresAt: number; value: PriorRoundHistory[] }): void {
    // Drop expired keys first — a TTL alone leaks on a busy instance.
    const nowMs = entry.expiresAt - priorRoundsCacheTtlMs;
    for (const [key, cached] of priorRoundsCache) {
      if (cached.expiresAt <= nowMs) priorRoundsCache.delete(key);
    }
    // Delete-before-set moves this key newest; drop oldest when full.
    priorRoundsCache.delete(cacheKey);
    if (priorRoundsCache.size >= maxCachedPriorRounds) {
      const oldestKey = priorRoundsCache.keys().next().value;
      if (oldestKey !== undefined) priorRoundsCache.delete(oldestKey);
    }
    priorRoundsCache.set(cacheKey, entry);
  }

  // Older jobs on the same slug and creator — capped transcripts only.
  async function loadPriorRounds(
    record: SubmissionRecord,
    locale: string,
    viewerUid?: string,
    viewerOwnsSlug = false,
  ): Promise<PriorRoundHistory[]> {
    if (!store || !record.slug || !viewerUid) return [];
    // Earlier rounds carry private chat, and a status token names no one.
    if (!viewerOwnsSlug && !(await canActOnSlug(store, record.slug, viewerUid, 'read'))) return [];
    const cacheKey = `${record.slug}:${record.jobId}:${locale}`;
    const cached = priorRoundsCache.get(cacheKey);
    const currentTime = now();
    if (cached && cached.expiresAt > currentTime) return cached.value;

    // Started before this one, whoever built them: the slug's own history.
    const siblings = (await store.listSubmissionsBySlug(record.slug))
      .filter((sibling) => startedBefore(sibling, record))
      .slice(0, maxPriorRounds)
      .reverse();

    const rounds = await Promise.all(
      siblings.map(async (sibling): Promise<PriorRoundHistory | null> => {
        const [messages, rawEvents] = await Promise.all([
          store!.listCreatorMessages(sibling.jobId, { limit: maxPriorEntriesPerRound }),
          store!.listBuildEvents(sibling.jobId, { limit: maxPriorEntriesPerRound }),
        ]);
        const events = rawEvents.filter((event) => !isPresenceEventText(event.text, event.createdAt));
        const revisionEntries: PriorRoundEntry[] = localizeRevisions(
          messages.map((message) => ({
            text: stripPlaytestContext(message.text),
            createdAt: message.createdAt,
            ...(revisionOriginOf(message) ? { origin: revisionOriginOf(message) } : {}),
            ...(message.textLocalized && message.locale
              ? { textLocalized: stripPlaytestContext(message.textLocalized), locale: message.locale }
              : {}),
          })),
          locale,
        ).map((revision) => ({
          kind: 'revision' as const,
          text: revision.text,
          createdAt: revision.createdAt,
          ...(revision.origin === 'agent' || revision.origin === 'studio' ? { origin: revision.origin } : {}),
        }));
        const eventEntries: PriorRoundEntry[] = localizeEvents(events, locale).map((event) => ({
          kind: 'event' as const,
          text: event.text,
          createdAt: event.createdAt,
          ...(event.step ? { step: event.step } : {}),
        }));
        const entries = [...revisionEntries, ...eventEntries]
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(-maxPriorEntriesPerRound);
        if (entries.length === 0) return null;
        const state = sibling.state ?? 'queued';
        return {
          id: String(sibling.jobId),
          createdAt: sibling.createdAt,
          ...(sibling.publishedAt ? { publishedAt: sibling.publishedAt } : {}),
          status: sibling.abandonedAt ? 'abandoned' : toSubmissionStatus(state),
          entries,
        };
      }),
    );

    const value = rounds.filter((round): round is PriorRoundHistory => round !== null);
    rememberPriorRounds(cacheKey, { value, expiresAt: currentTime + priorRoundsCacheTtlMs });
    return value;
  }

  // What the agent sent directly, plus live heartbeat fields.
  async function attachBuildEvents(
    status: SubmissionStatusResponse,
    jobId: number,
    locale: string,
    viewerUid?: string,
  ): Promise<SubmissionStatusResponse> {
    const [loadedEvents, media, playable, record] = await Promise.all([
      loadBuildEvents(jobId),
      buildMedia(jobId, locale),
      buildPlayables(jobId, locale),
      // Soft: a store blip must not 500 a cached status poll.
      store ? store.getSubmission(jobId).catch(() => null) : Promise.resolve(null),
    ]);
    // One resolution serves the viewer test and the quota owner.
    const access =
      store && record?.slug && viewerUid ? await resolveGameAccess(store, record.slug).catch(() => null) : null;
    // State is a receipt the token carries; what was said is not.
    const viewerOwns = Boolean(
      store &&
      record &&
      viewerUid &&
      (record.slug ? access && canActOnGame(access, viewerUid, 'read') : record.ownerUid === viewerUid),
    );
    // Drop leftover synthetic presence steps from before heartbeats stopped writing chat.
    const events = loadedEvents.filter((event) => !isPresenceEventText(event.text, event.createdAt));
    const next: SubmissionStatusResponse = {
      ...status,
      ...(viewerOwns && events.length > 0 ? { events: localizeEvents(events, locale) } : {}),
      ...(viewerOwns && media.length > 0 ? { media } : {}),
      ...(viewerOwns && playable.length > 0 ? { playable } : {}),
      // Resolved here, not in nativeJobStatus, so the cache stays language-neutral.
      ...(status.progress
        ? {
            progress: {
              ...status.progress,
              revisions: viewerOwns ? localizeRevisions(status.progress.revisions, locale) : [],
            },
          }
        : {}),
      // Authored prose, not state: same viewer test as events.
      ...(!viewerOwns && status.previewGate ? { previewGate: withoutGateReport(status.previewGate) } : {}),
      ...(!viewerOwns && status.recentBuilds
        ? { recentBuilds: receiptBuilds(status.recentBuilds, jobId, record).map(withoutAuthoredDetail) }
        : {}),
    };
    if (!record) return finishReceiptStatus(next, record, viewerOwns);
    next.roundStartedAt = record.roundStartedAt ?? record.createdAt;
    applyRoundStartSignal(next, record);
    // Must clear stale keys too — a resumed agent drops agentEndedAt/stall.
    if (record.lastAgentSignalAt) next.lastAgentSignalAt = record.lastAgentSignalAt;
    else delete next.lastAgentSignalAt;
    if (record.lastAgentPresence) next.lastAgentPresence = record.lastAgentPresence;
    else delete next.lastAgentPresence;
    if (record.agentEndedAt) next.agentEndedAt = record.agentEndedAt;
    else delete next.agentEndedAt;
    // Only a member picks a builder; the quota is theirs.
    if (managedAvailabilityGate && viewerOwns) {
      // The quota belongs to whoever owns the game now, not the author.
      const quotaUid = (access && canonicalCreatorOwnerUid(access)) || record.ownerUid;
      next.platformBuilder = await managedAvailabilityGate.peek(quotaUid, new Date(now()).toISOString().slice(0, 10));
    } else {
      delete next.platformBuilder;
    }

    const stall = detectStall({
      state: record.state ?? 'queued',
      stateSince: record.stateSince ?? record.createdAt,
      lastAgentSignalAt: record.lastAgentSignalAt,
      agentState: record.agentState,
      agentEndedAt: record.agentEndedAt,
      now: now(),
      builder: builderOf(record),
    });
    if (stall) next.stall = stall;
    else delete next.stall;
    // Soft: a failed lookup must not 500 the poll.
    const held = store && viewerOwns ? gateHoldStatus(store, record, options.gateRunGate, now(), viewerUid) : undefined;
    const gateHold = await held?.catch(() => undefined);
    if (gateHold) next.gateHold = gateHold;
    // The card lands in the member thread; only members wait.
    const dreamAt = new Date(now()).toISOString();
    const version = record.previewVersion ?? record.deliveredVersion;
    if (viewerOwns && dreamRunInProgress(record.dreamRun, version, dreamAt, record.roundGeneration ?? 1)) {
      next.dreaming = { since: record.dreamRun!.claimedAt };
    } else delete next.dreaming;

    const trustedReceiptVersion = await refreshReceiptGateProgress(next, record, gamesStore, jobId);

    // Soft: sibling history must not 500 the live thread poll.
    if (viewerOwns) {
      try {
        const priorRounds = await loadPriorRounds(record, locale, viewerUid, true);
        if (priorRounds.length > 0) next.priorRounds = priorRounds;
        else delete next.priorRounds;
      } catch {
        delete next.priorRounds;
      }
    } else {
      delete next.priorRounds;
    }

    // Backfilled from the channel, which only a member reads.
    if (viewerOwns && next.recentBuilds && next.recentBuilds.length > 0) {
      try {
        next.recentBuilds = await hydrateRecentBuildSummaries({
          builds: next.recentBuilds,
          locale,
          loadEvents: async (id) => (id === jobId ? loadedEvents : loadBuildEvents(id)),
          isPresenceEventText,
        });
      } catch (error) {
        void error;
      }
    }

    if (viewerOwns) await attachAgentActivity(next, record, options.readAgentActivity, now, locale);
    // Recomputed with the stall: a cache hit overlays a fresher signal.
    const floor = statusPollFloorMs({
      terminal: next.status === 'published' || next.status === 'abandoned',
      dispatched: next.phase === 'dispatched' && stillBooting(record.stateSince, now()),
      msSinceMovement: sinceMovement(record, next, now()),
    });
    if (floor === undefined) delete next.pollAfterMs;
    else next.pollAfterMs = floor;

    return finishReceiptStatus(next, record, viewerOwns, trustedReceiptVersion);
  }

  function invalidateEvents(jobId: number): void {
    eventsCache.delete(jobId);
  }

  function invalidateMedia(jobId: number): void {
    mediaGeneration.set(jobId, (mediaGeneration.get(jobId) ?? 0) + 1);
    previewsCache.delete(jobId);
    shotsCache.delete(jobId);
  }

  return { attachBuildEvents, invalidateEvents, invalidateMedia };
}
