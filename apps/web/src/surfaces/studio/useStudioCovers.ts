import { useMemo } from 'react';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from '../../catalog.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import { buildMediaUrl } from '../../submissionApi.js';

export type StudioCoverOf = (game: StudioShelfGame, size?: 'small' | 'large') => string | undefined;

// Catalog picture for public games, the build's frame for drafts.
export function useStudioCovers(entries?: readonly CatalogEntry[]): StudioCoverOf {
  return useMemo(() => {
    const files = new Map<string, string>();
    for (const entry of entries ?? []) {
      const shots = entry.media?.screenshots ?? [];
      const file = shots[defaultScreenshotIndex(shots)]?.file;
      if (file) files.set(entry.slug, file);
    }
    return (game, size = 'small') => {
      const file = game.slug ? files.get(game.slug) : undefined;
      const poster = file ? catalogMediaUrl(game.slug!, file, size === 'small' ? 160 : 640) : undefined;
      const frame = game.cover ? buildMediaUrl(game.token, game.cover) : undefined;
      return isStudioGameShelfLive(game) ? (poster ?? frame) : (frame ?? poster);
    };
  }, [entries]);
}
