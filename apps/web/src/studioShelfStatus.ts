import type { StudioGame } from './studioApi.js';
import { isStudioGameShelfLive } from './studioShelf.js';

export type StudioShelfStatusKind =
  'needs_fixes' | 'ready_to_submit' | 'publishing' | 'building' | 'waiting_on_you' | 'live' | 'draft';

// Idle building drafts older than 72h stop counting as actively needing attention.
export const STUDIO_ATTENTION_WINDOW_MS = 72 * 60 * 60 * 1000;

function lastActivityMs(game: StudioGame): number {
  const raw = game.lastActivityAt ?? game.createdAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function needsStudioAttention(game: StudioGame, nowMs = Date.now()): boolean {
  const status = game.lastKnownStatus;
  if (status === 'needs_changes' || status === 'in_review' || status === 'publishing') return true;
  if (status === 'building' || status === 'queued') {
    const at = lastActivityMs(game);
    return at > 0 && nowMs - at <= STUDIO_ATTENTION_WINDOW_MS;
  }
  return false;
}

export function studioShelfStatusKind(
  game: StudioGame & { livePublishedAt?: string },
  nowMs = Date.now(),
): StudioShelfStatusKind {
  const status = game.lastKnownStatus;
  if (status === 'needs_changes') return 'needs_fixes';
  if (status === 'in_review') return 'ready_to_submit';
  if (status === 'publishing') return 'publishing';
  if (status === 'building' || status === 'queued') {
    const at = lastActivityMs(game);
    if (at > 0 && nowMs - at <= STUDIO_ATTENTION_WINDOW_MS) return 'building';
    return 'waiting_on_you';
  }
  if (isStudioGameShelfLive(game)) return 'live';
  return 'draft';
}
