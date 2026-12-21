import { useMemo } from 'react';
import type { CatalogEntry } from '../../catalog.js';
import { getRecentPlays } from '../../recentPlays.js';
import { RAIL_CARD_LIMIT } from './CatalogRail.js';
import { hasVerifiedTouch, isMobilePlayable } from './catalogCardMeta.js';
import { categorizeCatalogEntry } from './catalogCategory.js';
import { similarCatalogEntries } from './catalogSimilarity.js';
import { pickNextGames } from './nextGames.js';

export type HomeBentoSelection = {
  tall: CatalogEntry;
  party: CatalogEntry;
  compact: [CatalogEntry, CatalogEntry];
};

const SPOTLIGHT_LIMIT = 5;

function isTouchDevice(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

// Portrait-ready touch games first, then any touch game, then the rest.
function touchTiers(entries: CatalogEntry[]): CatalogEntry[][] {
  return [
    entries.filter(isMobilePlayable),
    entries.filter((entry) => hasVerifiedTouch(entry) && !isMobilePlayable(entry)),
    entries.filter((entry) => !hasVerifiedTouch(entry)),
  ];
}

// The hero's daily rotation, plus pools ordered for this device.
export function pickHeroPools(flagships: CatalogEntry[], order: CatalogEntry[], touchDevice: boolean) {
  if (!touchDevice) return { daily: flagships, flagships, order };
  const [portrait = [], landscape = [], rest = []] = touchTiers(flagships);
  const touchOrder = touchTiers(order);
  // No touch flagship: lead with the best-ranked touch game instead.
  const standIn = [...(touchOrder[0] ?? []), ...(touchOrder[1] ?? [])].slice(0, 1);
  const daily = [portrait, landscape, standIn, rest].find((tier) => tier.length > 0) ?? [];
  return { daily, flagships: [...portrait, ...landscape, ...rest], order: touchOrder.flat() };
}

function pickSpotlightEntries(
  featuredEntry: CatalogEntry | null,
  flagshipEntries: CatalogEntry[],
  desiredOrder: CatalogEntry[],
): CatalogEntry[] {
  if (!featuredEntry) return [];
  const picked: CatalogEntry[] = [featuredEntry];
  const seen = new Set<string>([featuredEntry.slug]);
  const seenGenres = new Set<string>([featuredEntry.genre.toLowerCase()]);

  const tryAdd = (pool: CatalogEntry[], distinctGenre: boolean, requireVideo: boolean) => {
    for (const candidate of pool) {
      if (picked.length >= SPOTLIGHT_LIMIT) return;
      if (seen.has(candidate.slug)) continue;
      if (requireVideo && !candidate.media?.video) continue;
      const genreKey = candidate.genre.toLowerCase();
      if (distinctGenre && genreKey && seenGenres.has(genreKey)) continue;
      seen.add(candidate.slug);
      if (genreKey) seenGenres.add(genreKey);
      picked.push(candidate);
    }
  };

  tryAdd(flagshipEntries, true, true);
  tryAdd(flagshipEntries, false, true);
  tryAdd(flagshipEntries, false, false);
  tryAdd(desiredOrder, true, true);
  tryAdd(desiredOrder, false, true);
  tryAdd(desiredOrder, false, false);
  return picked;
}

function pickBentoSelection(
  spotlightEntries: CatalogEntry[],
  flagshipEntries: CatalogEntry[],
  desiredOrder: CatalogEntry[],
  catalogEntries: CatalogEntry[],
): HomeBentoSelection | null {
  const heroSlugs = new Set(spotlightEntries.slice(0, 4).map((entry) => entry.slug));
  const remaining = desiredOrder.filter((entry) => !heroSlugs.has(entry.slug));
  if (remaining.length < 4) return null;

  const flagshipRemaining = flagshipEntries.filter((entry) => !heroSlugs.has(entry.slug));
  const allRemaining = catalogEntries.filter((entry) => !heroSlugs.has(entry.slug));
  const used = new Set<string>();
  const hasShot = (entry: CatalogEntry) => Boolean(entry.media?.screenshots?.length);

  const take = (pools: CatalogEntry[][], predicate: (entry: CatalogEntry) => boolean): CatalogEntry | null => {
    for (const pool of pools) {
      for (const entry of pool) {
        if (used.has(entry.slug) || !predicate(entry)) continue;
        used.add(entry.slug);
        return entry;
      }
    }
    return null;
  };

  const tall =
    take([flagshipRemaining, remaining], (e) => categorizeCatalogEntry(e).includes('rpg_adventure') && hasShot(e)) ??
    take([flagshipRemaining, remaining], hasShot) ??
    take([remaining], () => true);

  const party =
    take([flagshipRemaining, remaining, allRemaining], (e) => Boolean(e.multiplayer) && hasShot(e)) ??
    take([flagshipRemaining, remaining], hasShot) ??
    take([remaining], () => true);

  const usedGenres = new Set([tall, party].flatMap((entry) => (entry?.genre ? [entry.genre.toLowerCase()] : [])));
  const pickCompact = () => {
    const picked =
      take([flagshipRemaining, remaining], (e) => hasShot(e) && !usedGenres.has(e.genre.toLowerCase())) ??
      take([flagshipRemaining, remaining], hasShot) ??
      take([remaining], () => true);
    if (picked?.genre) usedGenres.add(picked.genre.toLowerCase());
    return picked;
  };

  const compactA = pickCompact();
  const compactB = pickCompact();
  if (!tall || !party || !compactA || !compactB) return null;
  return { tall, party, compact: [compactA, compactB] };
}

// Derives featured spotlight, similar picks, fixed rails, and post-exit suggestions.
export function useCuratedCatalogLists({
  catalogEntries,
  featuredPool,
  desiredOrder,
  newestSlugs,
  lastExitedGame,
}: {
  catalogEntries: CatalogEntry[];
  featuredPool: string[];
  desiredOrder: CatalogEntry[];
  newestSlugs: string[];
  lastExitedGame: CatalogEntry | null;
}) {
  const flagshipEntries = useMemo(() => {
    const bySlug = new Map(catalogEntries.map((entry) => [entry.slug, entry]));
    return featuredPool.flatMap((slug) => {
      const entry = bySlug.get(slug);
      return entry ? [entry] : [];
    });
  }, [catalogEntries, featuredPool]);

  const heroPools = useMemo(
    () => pickHeroPools(flagshipEntries, desiredOrder, isTouchDevice()),
    [flagshipEntries, desiredOrder],
  );

  const featuredEntry = useMemo(() => {
    if (heroPools.daily.length > 0) {
      const dayIndex = Math.floor(Date.now() / 86_400_000) % heroPools.daily.length;
      return heroPools.daily[dayIndex];
    }
    return heroPools.order[0] ?? null;
  }, [heroPools]);

  const spotlightEntries = useMemo(
    () => pickSpotlightEntries(featuredEntry, heroPools.flagships, heroPools.order),
    [featuredEntry, heroPools],
  );

  const bentoSelection = useMemo(
    () => pickBentoSelection(spotlightEntries, flagshipEntries, desiredOrder, catalogEntries),
    [spotlightEntries, flagshipEntries, desiredOrder, catalogEntries],
  );

  const startHereEntries = useMemo(
    () => flagshipEntries.filter((entry) => entry.slug !== featuredEntry?.slug).slice(0, RAIL_CARD_LIMIT),
    [flagshipEntries, featuredEntry],
  );

  const featuredMoreLikeThis = useMemo(
    () => (featuredEntry ? similarCatalogEntries(featuredEntry, desiredOrder) : []),
    [featuredEntry, desiredOrder],
  );

  const continuePlayingBySlug = new Map(catalogEntries.map((entry) => [entry.slug, entry]));
  const continuePlayingEntries = getRecentPlays()
    .flatMap((slug) => {
      const entry = continuePlayingBySlug.get(slug);
      return entry ? [entry] : [];
    })
    .slice(0, RAIL_CARD_LIMIT);

  const partyEntries = useMemo(
    () => catalogEntries.filter((entry) => entry.multiplayer).slice(0, RAIL_CARD_LIMIT),
    [catalogEntries],
  );

  const recentlyAddedEntries = useMemo(() => {
    const bySlug = new Map(catalogEntries.map((entry) => [entry.slug, entry]));
    return newestSlugs
      .flatMap((slug) => {
        const entry = bySlug.get(slug);
        return entry ? [entry] : [];
      })
      .slice(0, RAIL_CARD_LIMIT);
  }, [catalogEntries, newestSlugs]);

  const postPlayNextGames = useMemo(
    () => (lastExitedGame ? pickNextGames(lastExitedGame, desiredOrder, getRecentPlays(), 4) : []),
    [lastExitedGame, desiredOrder],
  );

  return {
    featuredEntry,
    spotlightEntries,
    bentoSelection,
    featuredMoreLikeThis,
    startHereEntries,
    continuePlayingEntries,
    partyEntries,
    recentlyAddedEntries,
    postPlayNextGames,
  };
}
