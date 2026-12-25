import type { StudioTab } from '../../core/router.js';
import type { StudioGame } from '../../studioApi.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import type { StudioModeAccess } from './studioModes.js';

// Always the thread — build and live ask the same question.
export function defaultTabFor(): StudioTab {
  return 'thread';
}

// Stats need players, so only a public game has them.
function hasStudioStats(game: StudioShelfGame): boolean {
  return Boolean(game.slug) && game.lastKnownStatus !== 'abandoned' && isStudioGameShelfLive(game);
}

export function tabAvailable(game: StudioGame, tab: StudioTab): boolean {
  // Edit opens for any slugged game (shows empty state if uneditable).
  if (tab === 'edit') return Boolean(game.slug);

  // Code surface: any owned game with a slug, no manifest gate.
  if (tab === 'code') return Boolean(game.codeSurface && game.slug);
  if (tab === 'stats') return hasStudioStats(game);
  return true;
}

export function resolveTab(game: StudioGame, requested?: StudioTab): StudioTab {
  if (requested && tabAvailable(game, requested)) return requested;
  return defaultTabFor();
}

// Slug when it has one; token is the pre-slug fallback.
export function studioAddress(game: StudioGame): string {
  return game.slug ?? game.token;
}

export function studioModeAccess(game: StudioShelfGame): StudioModeAccess {
  return {
    hasSlug: tabAvailable(game, 'edit'),
    canCode: tabAvailable(game, 'code'),
    hasStats: tabAvailable(game, 'stats'),
  };
}
