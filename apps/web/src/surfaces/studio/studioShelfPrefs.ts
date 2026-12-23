import { useMemo, useSyncExternalStore } from 'react';
import type { StudioShelfGame } from '../../studioShelf.js';

// Kept in this browser: pins, games set aside, recently opened ones.
const KEY = 'gdpl:studio-shelf-prefs';
const MAX_OPENED = 12;

export type StudioShelfPrefs = {
  pinned: string[];
  // Game to the activity it had when set aside.
  later: Record<string, string>;
  opened: string[];
};

const EMPTY: StudioShelfPrefs = { pinned: [], later: {}, opened: [] };
let cache: { raw: string | null; prefs: StudioShelfPrefs } = { raw: null, prefs: EMPTY };
const listeners = new Set<() => void>();

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

function parse(raw: string | null): StudioShelfPrefs {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<StudioShelfPrefs> | null;
    const later = value?.later && typeof value.later === 'object' ? value.later : {};
    return {
      pinned: strings(value?.pinned),
      later: Object.fromEntries(Object.entries(later).filter(([, at]) => typeof at === 'string')),
      opened: strings(value?.opened),
    };
  } catch {
    return EMPTY;
  }
}

function read(): StudioShelfPrefs {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return cache.prefs;
  }
  if (raw !== cache.raw) cache = { raw, prefs: parse(raw) };
  return cache.prefs;
}

function write(prefs: StudioShelfPrefs) {
  const raw = JSON.stringify(prefs);
  cache = { raw, prefs };
  try {
    window.localStorage.setItem(KEY, raw);
  } catch {
    // Storage off: the choice lasts until reload.
  }
  listeners.forEach((listener) => listener());
}

// A slug outlives a round; the token does not.
export function shelfKey(game: StudioShelfGame): string {
  return game.slug ?? game.token;
}

function activityOf(game: StudioShelfGame): string {
  return game.lastActivityAt ?? game.createdAt;
}

export function isPinned(prefs: StudioShelfPrefs, game: StudioShelfGame): boolean {
  return prefs.pinned.includes(shelfKey(game));
}

// Anything new in the game brings it back.
export function isSetAside(prefs: StudioShelfPrefs, game: StudioShelfGame): boolean {
  return prefs.later[shelfKey(game)] === activityOf(game);
}

export function togglePinned(game: StudioShelfGame) {
  const prefs = read();
  const key = shelfKey(game);
  write({
    ...prefs,
    pinned: prefs.pinned.includes(key) ? prefs.pinned.filter((item) => item !== key) : [key, ...prefs.pinned],
  });
}

export function setAside(games: readonly StudioShelfGame[], aside: boolean) {
  const prefs = read();
  const later = { ...prefs.later };
  for (const game of games) {
    if (aside) later[shelfKey(game)] = activityOf(game);
    else delete later[shelfKey(game)];
  }
  write({ ...prefs, later });
}

export function noteOpened(game: StudioShelfGame) {
  const prefs = read();
  const key = shelfKey(game);
  if (prefs.opened[0] === key) return;
  write({ ...prefs, opened: [key, ...prefs.opened.filter((item) => item !== key)].slice(0, MAX_OPENED) });
}

export function useStudioShelfPrefs(): StudioShelfPrefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => EMPTY,
  );
}

const activityMs = (game: StudioShelfGame) => Date.parse(activityOf(game)) || 0;

// The rail's few games: pinned, newest, always the open one.
export function useRailGames(games: readonly StudioShelfGame[], activeToken: string | null, max = 5) {
  const prefs = useStudioShelfPrefs();
  return useMemo(() => {
    const sorted = [...games].sort(
      (a, b) =>
        Number(isPinned(prefs, b)) - Number(isPinned(prefs, a)) ||
        Number(isSetAside(prefs, a)) - Number(isSetAside(prefs, b)) ||
        activityMs(b) - activityMs(a),
    );
    const shown = sorted.slice(0, max);
    const active = sorted.find((game) => game.token === activeToken);
    if (active && !shown.includes(active)) shown[shown.length - 1] = active;
    return shown;
  }, [games, activeToken, max, prefs]);
}
