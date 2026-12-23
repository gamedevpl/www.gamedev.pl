import {
  isStudioGameShelfLive,
  sortStudioGames,
  studioShelfStatusKind,
  type StudioShelfGame,
} from '../../studioShelf.js';

// Not a game address: a slug never starts with a tilde.
export const STUDIO_LIBRARY = '~games';
export const STUDIO_LIBRARY_PATH = `/studio/${STUDIO_LIBRARY}`;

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

export type StudioMatterKind = 'asks' | 'proposals' | 'ready_to_submit' | 'needs_fixes';
export type StudioMatter = { kind: StudioMatterKind; game: StudioShelfGame };

export type StudioHomePlan = {
  // One entry per game that waits for the creator, newest first.
  waiting: StudioMatter[];
  working: StudioShelfGame[];
  // Drafts nobody moves: untouched for days, or never sent.
  drafts: StudioShelfGame[];
  anyLive: boolean;
};

function activityMs(game: StudioShelfGame): number {
  return Date.parse(game.lastActivityAt ?? game.createdAt) || 0;
}

export function newestActivityFirst(games: readonly StudioShelfGame[]): StudioShelfGame[] {
  return [...games].sort((a, b) => activityMs(b) - activityMs(a));
}

export function planStudioHome(
  games: readonly StudioShelfGame[],
  pendingReviews: ReadonlyMap<string, number>,
  isSetAside: (game: StudioShelfGame) => boolean = () => false,
  nowMs = Date.now(),
): StudioHomePlan {
  const plan: StudioHomePlan = { waiting: [], working: [], drafts: [], anyLive: games.some(isStudioGameShelfLive) };
  for (const game of newestActivityFirst(games)) {
    const kind = studioShelfStatusKind(game, nowMs);
    if (kind === 'building' || kind === 'publishing') {
      plan.working.push(game);
      continue;
    }
    if (isSetAside(game)) continue;
    if (kind === 'asks' || kind === 'needs_fixes' || kind === 'ready_to_submit') plan.waiting.push({ kind, game });
    else if (game.slug && pendingReviews.get(game.slug)) plan.waiting.push({ kind: 'proposals', game });
    else if (kind === 'waiting_on_you' || kind === 'draft') plan.drafts.push(game);
  }
  return plan;
}
