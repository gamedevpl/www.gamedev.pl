import type { PriorRoundHistory } from '../platform/submission-status.js';

// Siblings rarely change; outlast long interactive sessions and orphaned polling.
const priorRoundsCacheTtlMs = 15 * 60_000;
const maxCachedPriorRounds = 100;
// Takedowns skip the cache; re-list the slug this often.
const takedownRelistMs = 60_000;

export interface PriorRoundsEntry {
  expiresAt: number;
  value: PriorRoundHistory[];
  // Any round of the slug was taken down.
  takenDown: boolean;
  listedUntil: number;
}

// One per assembler; keyed by slug, job and locale.
export function createPriorRoundsCache() {
  const priorRoundsCache = new Map<string, PriorRoundsEntry>();

  function rememberPriorRounds(cacheKey: string, entry: PriorRoundsEntry): void {
    // Drop expired keys first — a TTL alone leaks on a busy instance.
    const nowMs = entry.expiresAt - priorRoundsCacheTtlMs;
    for (const [key, cached] of priorRoundsCache) {
      if (cached.expiresAt <= nowMs) priorRoundsCache.delete(key);
    }
    // Delete-before-set moves this key newest; drop oldest when full.
    priorRoundsCache.delete(cacheKey);
    if (priorRoundsCache.size >= maxCachedPriorRounds) {
      const oldestKey = priorRoundsCache.keys().next().value;
      if (oldestKey !== undefined) priorRoundsCache.delete(oldestKey);
    }
    priorRoundsCache.set(cacheKey, entry);
  }

  return { priorRoundsCache, priorRoundsCacheTtlMs, takedownRelistMs, rememberPriorRounds };
}
