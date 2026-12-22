export interface GameCommunityStats {
  slug: string;
  sessions: number;
  votesUp: number;
  medianPlaySeconds: number | null;
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export function parseGameStats(body: unknown): GameCommunityStats[] {
  if (typeof body !== 'object' || body === null || !Array.isArray((body as { stats?: unknown }).stats)) {
    return [];
  }
  return (body as { stats: unknown[] }).stats.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const row = item as { slug?: unknown; sessions?: unknown; votesUp?: unknown; medianPlaySeconds?: unknown };
    if (typeof row.slug !== 'string' || !SLUG_PATTERN.test(row.slug)) return [];
    const sessions =
      typeof row.sessions === 'number' && Number.isFinite(row.sessions) ? Math.max(0, Math.floor(row.sessions)) : 0;
    const votesUp =
      typeof row.votesUp === 'number' && Number.isFinite(row.votesUp) ? Math.max(0, Math.floor(row.votesUp)) : 0;
    const medianPlaySeconds =
      typeof row.medianPlaySeconds === 'number' && Number.isFinite(row.medianPlaySeconds) && row.medianPlaySeconds > 0
        ? Math.round(row.medianPlaySeconds)
        : null;
    return [{ slug: row.slug, sessions, votesUp, medianPlaySeconds }];
  });
}

export function parseSlugList(body: unknown, key: string): string[] {
  if (typeof body !== 'object' || body === null) return [];
  const raw = (body as Record<string, unknown>)[key];
  if (!Array.isArray(raw)) return [];
  return raw.filter((slug): slug is string => typeof slug === 'string' && SLUG_PATTERN.test(slug));
}
