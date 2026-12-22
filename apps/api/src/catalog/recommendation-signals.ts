import type { RecommendGame, RecommendScorecardSignals } from './recommend.js';

export const NEW_THIS_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_RECENT_HINTS = 8;

export interface PublicGameStats {
  slug: string;
  sessions: number;
  votesUp: number;
  medianPlaySeconds: number | null;
}

export function parseRecentHints(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const slug = part.trim().toLowerCase();
    if (!SLUG_PATTERN.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
    if (out.length >= MAX_RECENT_HINTS) break;
  }
  return out;
}

export function buildNewestOrder(games: RecommendGame[], publishedAtBySlug: Map<string, string>): string[] {
  const dated = games
    .filter((game) => publishedAtBySlug.has(game.slug))
    .sort(
      (a, b) =>
        (publishedAtBySlug.get(b.slug) ?? '').localeCompare(publishedAtBySlug.get(a.slug) ?? '') ||
        a.slug.localeCompare(b.slug),
    )
    .map((game) => game.slug);
  const datedSet = new Set(dated);
  const undatedNewestFirst = [...games]
    .reverse()
    .filter((game) => !datedSet.has(game.slug))
    .map((game) => game.slug);
  return [...dated, ...undatedNewestFirst];
}

// Builds public card stats from already-loaded scorecards (no extra reads).
export function buildPublicGameStats(scorecards: ReadonlyMap<string, RecommendScorecardSignals>): PublicGameStats[] {
  return [...scorecards.entries()]
    .map(([slug, card]) => ({
      slug,
      sessions: Math.max(0, Math.floor(card.sessions)),
      votesUp: Math.max(0, Math.floor(card.votesUp)),
      medianPlaySeconds:
        typeof card.medianPlaySeconds === 'number' &&
        Number.isFinite(card.medianPlaySeconds) &&
        card.medianPlaySeconds > 0
          ? Math.round(card.medianPlaySeconds)
          : null,
    }))
    .sort((a, b) => b.sessions - a.sessions || a.slug.localeCompare(b.slug));
}

// Slugs published within the last 7 days, newest first.
export function buildNewThisWeekSlugs(publishedAtBySlug: ReadonlyMap<string, string>, nowMs: number): string[] {
  const cutoff = nowMs - NEW_THIS_WEEK_MS;
  return [...publishedAtBySlug.entries()]
    .filter(([, publishedAt]) => {
      const parsed = Date.parse(publishedAt);
      return Number.isFinite(parsed) && parsed >= cutoff;
    })
    .sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]))
    .map(([slug]) => slug);
}
