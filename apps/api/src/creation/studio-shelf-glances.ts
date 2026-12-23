import type { BuildMediaItem, StudioShelfGlance } from '@gamedevpl/contract';
import { DREAM_SHOT_LABELS } from '../platform/dream-shots.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { isActiveBuildRound, resolveJobState } from './job-state.js';

// Uploaded by the creator, so never a picture of the game.
const NOT_GAME_FRAMES = [...DREAM_SHOT_LABELS, 'creator-reference'];
const MAX_CACHED_COVERS = 5_000;

type CachedCover = { stamp: string; cover: BuildMediaItem | null };

// New pictures arrive with agent activity, so the stamp retires a cover.
function activityStamp(record: SubmissionRecord): string {
  return [record.lastAgentSignalAt, record.stateSince, record.previewVersion, record.deliveredVersion].join('|');
}

// One picture per shelf row, read once per change.
export function createShelfGlances(store: Pick<Store, 'listBuildShots'>) {
  const cache = new Map<number, CachedCover>();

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
    const cover: BuildMediaItem | null = shot ? { source: 'channel', ref: shot.id, createdAt: shot.createdAt } : null;
    if (cache.size >= MAX_CACHED_COVERS) cache.clear();
    cache.set(record.jobId, { stamp, cover });
    return cover;
  }

  return async (records: readonly SubmissionRecord[]): Promise<Map<number, StudioShelfGlance>> =>
    new Map(
      await Promise.all(
        records.map(async (record): Promise<[number, StudioShelfGlance]> => {
          const cover = await coverOf(record);
          return [
            record.jobId,
            { ...(cover ? { cover } : {}), ...(awaitsCreatorReply(record) ? { awaitsReply: true as const } : {}) },
          ];
        }),
      ),
    );
}

export function awaitsCreatorReply(record: SubmissionRecord): boolean {
  if (record.agentState !== 'waiting_for_user') return false;
  return isActiveBuildRound({ state: resolveJobState(record) ?? 'queued', transitions: record.transitions });
}
