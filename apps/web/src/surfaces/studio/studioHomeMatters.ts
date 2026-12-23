import { sortStudioGames, studioShelfStatusKind, type StudioShelfGame } from '../../studioShelf.js';

// Below this, opening the one game beats a list of matters.
export const STUDIO_HOME_MIN_GAMES = 3;

export function hasStudioHome(games: readonly StudioShelfGame[]): boolean {
  return games.length >= STUDIO_HOME_MIN_GAMES;
}

// The game `/studio` opens by itself; null means the home.
export function defaultStudioToken(games: readonly StudioShelfGame[], current: string | null = null): string | null {
  if (hasStudioHome(games)) return null;
  return current ?? sortStudioGames(games)[0]?.token ?? null;
}

export type StudioMatterKind = 'needs_fixes' | 'proposals' | 'ready_to_submit' | 'in_progress' | 'idle' | 'recent';
export type StudioMatterGroup = { kind: StudioMatterKind; games: StudioShelfGame[] };

function activityMs(game: StudioShelfGame): number {
  return Date.parse(game.lastActivityAt ?? game.createdAt) || 0;
}

export function newestActivityFirst(games: readonly StudioShelfGame[]): StudioShelfGame[] {
  return [...games].sort((a, b) => activityMs(b) - activityMs(a));
}

// Most pressing first; idle drafts last. Empty groups are left out.
export function studioMatters(
  games: readonly StudioShelfGame[],
  pendingReviews: ReadonlyMap<string, number>,
  nowMs = Date.now(),
): StudioMatterGroup[] {
  const sorted = newestActivityFirst(games);
  const ofKind = (...kinds: string[]) => sorted.filter((game) => kinds.includes(studioShelfStatusKind(game, nowMs)));
  const groups: StudioMatterGroup[] = [
    { kind: 'needs_fixes', games: ofKind('needs_fixes') },
    { kind: 'proposals', games: sorted.filter((game) => Boolean(game.slug && pendingReviews.get(game.slug))) },
    { kind: 'ready_to_submit', games: ofKind('ready_to_submit') },
    { kind: 'in_progress', games: ofKind('building', 'publishing') },
    { kind: 'idle', games: ofKind('waiting_on_you') },
  ];
  const waiting = groups.filter((group) => group.games.length > 0);
  // A calm shelf still offers a way back in.
  return waiting.length > 0 ? waiting : [{ kind: 'recent', games: sorted.slice(0, 4) }];
}

const PRESSING: ReadonlySet<StudioMatterKind> = new Set(['needs_fixes', 'proposals', 'ready_to_submit']);

export function countPressingMatters(groups: readonly StudioMatterGroup[]): number {
  return groups.reduce((sum, group) => sum + (PRESSING.has(group.kind) ? group.games.length : 0), 0);
}
