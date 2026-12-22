import type { CatalogEntry } from '../../catalog.js';
import { similarCatalogEntries } from './catalogSimilarity.js';

// Picks next games: genuinely similar first, then fresh catalog picks.
export function pickNextGames(
  current: Pick<CatalogEntry, 'slug' | 'genre'>,
  catalogEntries: CatalogEntry[],
  recentSlugs: readonly string[] = [],
  limit = 4,
): CatalogEntry[] {
  if (catalogEntries.length <= 1 || limit <= 0) return [];
  const recentSet = new Set(recentSlugs);
  const picked: CatalogEntry[] = [];
  const seen = new Set<string>([current.slug]);

  const add = (candidate: CatalogEntry) => {
    if (seen.has(candidate.slug) || picked.length >= limit) return;
    seen.add(candidate.slug);
    picked.push(candidate);
  };

  const similar = similarCatalogEntries(current as CatalogEntry, catalogEntries);
  for (const item of similar) {
    if (!recentSet.has(item.slug)) add(item);
  }
  for (const item of similar) add(item);

  for (const item of catalogEntries) {
    if (!recentSet.has(item.slug)) add(item);
  }
  for (const item of catalogEntries) add(item);

  return picked;
}
