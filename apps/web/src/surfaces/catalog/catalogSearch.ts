import type { CatalogEntry } from '../../catalog.js';
import { findMatchingGame, STOP_WORDS } from '../../findMatchingGame.js';

const MAX_LOCAL_RESULTS = 8;

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-ząćęłńóśźż0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((token) => token.length > 0);
}

// Ranks catalog games for the plain home search box.
export function searchCatalogEntries(query: string, entries: CatalogEntry[]): CatalogEntry[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2) return [];

  const tokens = tokenize(normalized);
  const meaningful = tokens.filter((token) => !STOP_WORDS.has(token) && token.length > 1);
  const searchTokens = meaningful.length > 0 ? meaningful : tokens;
  const intentHit = findMatchingGame(normalized, entries);

  const scored = entries
    .map((entry) => {
      const title = entry.title.toLowerCase();
      const slug = entry.slug.toLowerCase();
      const genre = entry.genre.toLowerCase();
      const tagline = `${entry.tagline?.en ?? ''} ${entry.tagline?.pl ?? ''}`.toLowerCase();
      const controls =
        `${entry.shortControls?.en ?? ''} ${entry.shortControls?.pl ?? ''} ${entry.controls}`.toLowerCase();
      const keywords = (entry.searchKeywords ?? []).map((k) => k.toLowerCase());

      let score = 0;
      if (intentHit && intentHit.slug === entry.slug) score += 90;
      if (title === normalized || slug === normalized) score += 120;
      else if (title.startsWith(normalized) || slug.startsWith(normalized)) score += 80;
      else if (title.includes(normalized) || slug.includes(normalized)) score += 60;
      if (genre.includes(normalized)) score += 45;
      if (tagline.includes(normalized)) score += 25;

      let matchedTokens = 0;
      for (const token of searchTokens) {
        if (title.includes(token) || slug.includes(token)) {
          score += 24;
          matchedTokens += 1;
        } else if (genre.includes(token)) {
          score += 18;
          matchedTokens += 1;
        } else if (keywords.some((k) => k.includes(token))) {
          score += 16;
          matchedTokens += 1;
        } else if (tagline.includes(token) || controls.includes(token)) {
          score += 8;
          matchedTokens += 1;
        }
      }

      if (searchTokens.length > 1 && matchedTokens === searchTokens.length) score += 20;
      return { entry, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, MAX_LOCAL_RESULTS)
    .map(({ entry }) => entry);

  return scored;
}
