import type { BuildMediaItem, StudioShelfGlance } from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import { DREAM_SHOT_LABELS } from '../platform/dream-shots.js';
import { readGateFrameRef } from '../platform/game-media.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { DEFAULT_STALL_THRESHOLDS, detectStall, isActiveBuildRound, resolveJobState } from './job-state.js';

// Uploaded by the creator, so never a picture of the game.
const NOT_GAME_FRAMES = [...DREAM_SHOT_LABELS, 'creator-reference'];
const MAX_CACHED_COVERS = 5_000;
const OLDER_VERSIONS = 4;

type CachedCover = { stamp: string; cover: BuildMediaItem | null };

// New pictures arrive with agent activity, so the stamp retires a cover.
function activityStamp(record: SubmissionRecord): string {
  return [record.lastAgentSignalAt, record.stateSince, record.previewVersion, record.deliveredVersion].join('|');
}

// One picture per shelf row, read once per change.
export function createShelfGlances(
  store: Pick<Store, 'listBuildShots' | 'getSubmission'>,
  gamesStore?: Pick<GamesStore, 'getDerivedArtifact' | 'listVersions'>,
  now: () => number = Date.now,
) {
  const cache = new Map<number, CachedCover>();

  async function gateCover(record: SubmissionRecord): Promise<BuildMediaItem | null> {
    const version = record.deliveredVersion ?? record.previewVersion;
    if (!gamesStore || !record.slug || !version) return null;
    const newest = await readGateFrameRef(gamesStore, record.slug, version);
    if (newest) return { source: 'gate', ref: newest };
    // A version still being checked has no frame; show the last one.
    for (const older of await gamesStore.listVersions(record.slug, { limit: OLDER_VERSIONS })) {
      if (older.version === version) continue;
      const ref = await readGateFrameRef(gamesStore, record.slug, older.version);
      if (ref) return { source: 'gate', ref };
    }
    return null;
  }

  async function coverOf(record: SubmissionRecord): Promise<BuildMediaItem | null> {
    const stamp = activityStamp(record);
    const cached = cache.get(record.jobId);
    if (cached?.stamp === stamp) return cached.cover;
    // A failed read only costs the picture.
    const shots = await store
      .listBuildShots(record.jobId, { limit: 1, pageSize: 4, excludeLabels: NOT_GAME_FRAMES })
      .catch(() => null);
    if (!shots) return null;
    const shot = shots[0];
    let cover: BuildMediaItem | null = shot ? { source: 'channel', ref: shot.id, createdAt: shot.createdAt } : null;
    if (!cover) {
      const gate = await gateCover(record).catch(() => undefined);
      if (gate === undefined) return null;
      cover = gate;
    }
    if (cache.size >= MAX_CACHED_COVERS) cache.clear();
    cache.set(record.jobId, { stamp, cover });
    return cover;
  }

  // The mirrored shelf leaves out the live agent fields.
  async function liveRecord(record: SubmissionRecord): Promise<SubmissionRecord> {
    if (record.transitions || record.abandonedAt || !mayAwaitReply(record)) return record;
    return (await store.getSubmission(record.jobId).catch(() => null)) ?? record;
  }

  return async (records: readonly SubmissionRecord[]): Promise<Map<number, StudioShelfGlance>> =>
    new Map(
      await Promise.all(
        records.map(async (row): Promise<[number, StudioShelfGlance]> => {
          const record = await liveRecord(row);
          const cover = await coverOf(record);
          return [
            record.jobId,
            {
              ...(cover ? { cover } : {}),
              ...(awaitsCreatorReply(record) ? { awaitsReply: true as const } : {}),
              ...(isWorkedOn(record, now()) ? { working: true as const } : {}),
            },
          ];
        }),
      ),
    );
}

function mayAwaitReply(record: SubmissionRecord): boolean {
  const state = resolveJobState(record) ?? 'queued';
  return state === 'needs_changes' || isActiveBuildRound({ state });
}

export function awaitsCreatorReply(record: SubmissionRecord): boolean {
  if (record.agentState !== 'waiting_for_user') return false;
  return isActiveBuildRound({ state: resolveJobState(record) ?? 'queued', transitions: record.transitions });
}

// True while an agent or our check moves this round.
export function isWorkedOn(record: SubmissionRecord, now: number): boolean {
  const state = resolveJobState(record) ?? 'queued';
  if (state === 'needs_changes' || !isActiveBuildRound({ state })) return false;
  const stall = detectStall({
    state,
    stateSince: record.stateSince ?? record.createdAt,
    lastAgentSignalAt: record.lastAgentSignalAt,
    agentState: record.agentState,
    agentEndedAt: record.agentEndedAt,
    builder: record.builder,
    now,
  });
  if (stall !== 'ended') return stall === null;
  // The agent left; its delivery is still being checked.
  return now - Date.parse(record.agentEndedAt ?? '') < DEFAULT_STALL_THRESHOLDS.gateNotStartedMs;
}
