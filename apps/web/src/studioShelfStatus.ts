import type { StudioGame } from './studioApi.js';
import { isStudioGameShelfLive } from './studioShelf.js';

export type StudioShelfStatusKind =
  'asks' | 'needs_fixes' | 'ready_to_submit' | 'publishing' | 'building' | 'waiting_on_you' | 'live' | 'draft';

// Idle building drafts older than 72h read as waiting on their creator.
export const STUDIO_ATTENTION_WINDOW_MS = 72 * 60 * 60 * 1000;

function lastActivityMs(game: StudioGame): number {
  const raw = game.lastActivityAt ?? game.createdAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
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
    if (game.awaitsReply) return 'asks';
    if (game.working) return 'building';
    const at = lastActivityMs(game);
    if (at > 0 && nowMs - at <= STUDIO_ATTENTION_WINDOW_MS) return 'building';
    return 'waiting_on_you';
  }
  if (isStudioGameShelfLive(game)) return 'live';
  return 'draft';
}

const ATTENTION_KINDS: ReadonlySet<StudioShelfStatusKind> = new Set([
  'asks',
  'needs_fixes',
  'ready_to_submit',
  'waiting_on_you',
]);

// Same source as the row label, so filter and label always agree.
export function needsStudioAttention(
  game: StudioGame & { livePublishedAt?: string },
  nowMs = Date.now(),
  pendingReviews?: ReadonlyMap<string, number>,
): boolean {
  if (ATTENTION_KINDS.has(studioShelfStatusKind(game, nowMs))) return true;
  return Boolean(game.slug && pendingReviews?.get(game.slug));
}
