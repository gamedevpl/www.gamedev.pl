import type { Store } from '../platform/store.js';

const APPROVAL_TTL_MS = 60_000;
const FAILED_READ_RETRY_MS = 5_000;

// GAME.json `"shell": "own"`; anything else keeps the standard bar.
export function declaresOwnShell(gameJson: string | null | undefined): boolean {
  if (!gameJson) return false;
  try {
    return (JSON.parse(gameJson) as { shell?: unknown } | null)?.shell === 'own';
  } catch {
    return false;
  }
}

// Operator allowlist, re-read each minute; a failed read approves nothing.
export function createOwnShellApproval(options: {
  store?: Pick<Store, 'ownShellGames'>;
  now: () => number;
}): (slug: string) => Promise<boolean> {
  const { store, now } = options;
  let approved: { slugs: Set<string>; expiresAt: number } | null = null;
  return async (slug) => {
    if (!store) return false;
    if (!approved || approved.expiresAt <= now()) {
      try {
        const stored = await store.ownShellGames.get();
        approved = { slugs: new Set(Object.keys(stored?.pages ?? {})), expiresAt: now() + APPROVAL_TTL_MS };
      } catch {
        approved = { slugs: new Set(), expiresAt: now() + FAILED_READ_RETRY_MS };
      }
    }
    return approved.slugs.has(slug);
  };
}
