import type { StudioTab } from '../../core/router.js';
import type { StudioGame } from '../../studioApi.js';

// Always the thread — build and live ask the same question.
export function defaultTabFor(): StudioTab {
  return 'thread';
}

export function tabAvailable(game: StudioGame, tab: StudioTab): boolean {
  // Edit opens for any slugged game (shows empty state if uneditable).
  if (tab === 'edit') return Boolean(game.slug);

  // Code surface: any owned game with a slug, no manifest gate.
  if (tab === 'code') return Boolean(game.codeSurface && game.slug);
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
