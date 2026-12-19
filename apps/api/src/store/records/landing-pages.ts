// A game allowed to show the LANDING.html it publishes.
export interface LandingPageEntry {
  updatedAt: string;
  updatedBy: string;
}

// The model where an allow covers every publish of the game.
export const LANDING_PAGES_CONFIG_VERSION = 2;

// Custom landing allowlist, written only by the operator console.
export interface LandingPagesConfig {
  version: typeof LANDING_PAGES_CONFIG_VERSION;
  // Bumped on every write; the console sends it back to detect races.
  revision: number;
  pages: Record<string, LandingPageEntry>;
  updatedAt?: string;
  updatedBy?: string;
  // Slugs from the old per-file model; never shown until allowed again.
  legacySlugs?: string[];
}

// Explicit changes; a stale list never re-adds a withdrawn game.
export interface LandingPagesChange {
  allow?: string[];
  remove?: string[];
  // Write only if the stored revision still matches.
  expectedRevision?: number;
}

export class LandingPagesConflictError extends Error {
  constructor(readonly currentRevision: number) {
    super(`landing allowlist changed (now revision ${currentRevision}); reload and retry`);
    this.name = 'LandingPagesConflictError';
  }
}
