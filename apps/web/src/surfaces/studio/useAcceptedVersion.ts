import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'gdpl:studio-accepted';
const MAX_GAMES = 100;
const listeners = new Set<() => void>();
let memory = '';

function raw(): string {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function readAll(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(raw() || '{}');
    return value && typeof value === 'object' ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function setAcceptedVersion(game: string, version: string | null) {
  const rest = Object.entries(readAll()).filter(([key]) => key !== game);
  const next = version ? [...rest, [game, version] as const].slice(-MAX_GAMES) : rest;
  memory = JSON.stringify(Object.fromEntries(next));
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    // Lasts until reload.
  }
  listeners.forEach((listener) => listener());
}

// The version its creator played and kept; not a publish.
export function useAcceptedVersion(game: string): [string | null, (version: string | null) => void] {
  const all = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, raw);
  const accepted = all ? (readAll()[game] ?? null) : null;
  return [accepted, useCallback((version: string | null) => setAcceptedVersion(game, version), [game])];
}
