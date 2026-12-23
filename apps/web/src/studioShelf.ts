import { SUBMISSION_IN_FLIGHT_STATES } from '@gamedevpl/contract';
import type { SubmissionState } from './submissionApi.js';
import type { StudioGame } from './studioApi.js';
import { needsStudioAttention } from './studioShelfStatus.js';
export {
  STUDIO_ATTENTION_WINDOW_MS,
  needsStudioAttention,
  studioShelfStatusKind,
  type StudioShelfStatusKind,
} from './studioShelfStatus.js';

/** In-progress builds — same “live” treatment as the home rail / studio shelf. */
export const STUDIO_LIVE_STATUSES: ReadonlySet<SubmissionState> = new Set(SUBMISSION_IN_FLIGHT_STATES);

export type StudioShelfFilter = 'all' | 'attention' | 'building' | 'live';

// One shelf row per game; livePublishedAt marks a live sibling behind an improve tip.
export type StudioShelfGame = StudioGame & { livePublishedAt?: string };

/** Show search + filter chips once the shelf is no longer a glanceable handful. */
export const STUDIO_SHELF_TOOLS_AT = 5;

export function isStudioGamePublished(game: StudioGame): boolean {
  if (game.live === false) return false;
  return Boolean(game.publishedAt && game.slug) || game.lastKnownStatus === 'published';
}

/** Live in the catalog — this job, or a published sibling collapsed behind an improve tip. */
export function isStudioGameShelfLive(game: StudioShelfGame): boolean {
  return game.live !== false && (isStudioGamePublished(game) || game.livePublishedAt !== undefined);
}

function shelfRank(game: StudioShelfGame): number {
  const status = game.lastKnownStatus;
  if (status && STUDIO_LIVE_STATUSES.has(status)) return 0;
  if (isStudioGameShelfLive(game)) return 1;
  return 2;
}

/** Active builds first, then live games, then the rest — newest within each band. */
export function sortStudioGames(games: readonly StudioShelfGame[]): StudioShelfGame[] {
  return [...games].sort((a, b) => {
    const byRank = shelfRank(a) - shelfRank(b);
    if (byRank !== 0) return byRank;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

// Collapse published game + active improve tip into one shelf row.
export function collapseStudioGames(games: readonly StudioGame[]): StudioShelfGame[] {
  const bySlug = new Map<string, StudioGame[]>();
  const unslugged: StudioShelfGame[] = [];

  for (const game of games) {
    if (!game.slug) {
      unslugged.push(game);
      continue;
    }
    const group = bySlug.get(game.slug);
    if (group) group.push(game);
    else bySlug.set(game.slug, [game]);
  }

  const collapsed: StudioShelfGame[] = [];
  for (const group of bySlug.values()) {
    const newest = [...group].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!;
    if (isStudioGamePublished(newest)) {
      collapsed.push(newest);
      continue;
    }
    const liveSibling = group.find((game) => isStudioGamePublished(game));
    collapsed.push(liveSibling ? { ...newest, livePublishedAt: liveSibling.publishedAt ?? '' } : newest);
  }

  return [...collapsed, ...unslugged];
}

export function matchesStudioShelfFilter(
  game: StudioShelfGame,
  filter: StudioShelfFilter,
  nowMs = Date.now(),
  pendingReviews?: ReadonlyMap<string, number>,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'attention') {
    return needsStudioAttention(game, nowMs, pendingReviews);
  }
  if (filter === 'building') {
    return Boolean(game.lastKnownStatus && STUDIO_LIVE_STATUSES.has(game.lastKnownStatus));
  }
  return isStudioGameShelfLive(game);
}

export function matchesStudioShelfQuery(game: StudioShelfGame, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return game.title.toLowerCase().includes(q) || (game.slug?.toLowerCase().includes(q) ?? false);
}

export function filterStudioGames(
  games: readonly StudioShelfGame[],
  opts: { filter?: StudioShelfFilter; query?: string; pendingReviews?: ReadonlyMap<string, number> } = {},
): StudioShelfGame[] {
  const filter = opts.filter ?? 'all';
  const query = opts.query ?? '';
  const nowMs = Date.now();
  return sortStudioGames(games).filter(
    (game) =>
      matchesStudioShelfFilter(game, filter, nowMs, opts.pendingReviews) && matchesStudioShelfQuery(game, query),
  );
}

// Two-letter mark from first two words, or first two letters of one word.
export function studioGameInitials(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) {
    const word = words[0]!;
    return word.slice(0, Math.min(2, word.length)).toLocaleUpperCase();
  }
  return `${words[0]![0]!}${words[1]![0]!}`.toLocaleUpperCase();
}
