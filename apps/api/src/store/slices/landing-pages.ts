import {
  LANDING_PAGES_CONFIG_VERSION,
  LandingPagesConflictError,
  type LandingPageEntry,
  type LandingPagesChange,
  type LandingPagesConfig,
} from '../records/landing-pages.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Reads the stored document; anything not version 2 grants nothing.
export function normalizeLandingPagesConfig(data: unknown): LandingPagesConfig {
  const raw = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const rows =
    typeof raw.pages === 'object' && raw.pages !== null && !Array.isArray(raw.pages)
      ? Object.entries(raw.pages as Record<string, unknown>).filter(
          ([slug, row]) => SLUG_PATTERN.test(slug) && typeof row === 'object' && row !== null,
        )
      : [];
  const revision = typeof raw.revision === 'number' && Number.isInteger(raw.revision) ? raw.revision : 0;
  const current = raw.version === LANDING_PAGES_CONFIG_VERSION;
  const pages: Record<string, LandingPageEntry> = {};
  const legacySlugs: string[] = [];
  for (const [slug, row] of rows) {
    const entry = row as Partial<LandingPageEntry> & { sha256?: unknown };
    // An old approval named one file's bytes, not every future publish.
    if (!current || entry.sha256 !== undefined) {
      legacySlugs.push(slug);
      continue;
    }
    pages[slug] = {
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
      updatedBy: typeof entry.updatedBy === 'string' ? entry.updatedBy : '',
    };
  }
  return {
    version: LANDING_PAGES_CONFIG_VERSION,
    revision,
    pages,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
    ...(typeof raw.updatedBy === 'string' ? { updatedBy: raw.updatedBy } : {}),
    ...(legacySlugs.length ? { legacySlugs: legacySlugs.sort() } : {}),
  };
}

// Applies explicit allows and removals; legacy rows are dropped on write.
export function applyLandingPagesChange(
  current: LandingPagesConfig,
  change: LandingPagesChange,
  updatedBy: string,
  now = new Date(),
): LandingPagesConfig {
  if (change.expectedRevision !== undefined && change.expectedRevision !== current.revision) {
    throw new LandingPagesConflictError(current.revision);
  }
  const allow = change.allow ?? [];
  const remove = change.remove ?? [];
  for (const slug of [...allow, ...remove]) {
    if (!SLUG_PATTERN.test(slug)) throw new Error(`invalid slug: ${slug}`);
  }
  const updatedAt = now.toISOString();
  const pages = { ...current.pages };
  for (const slug of remove) delete pages[slug];
  for (const slug of allow) pages[slug] ??= { updatedAt, updatedBy };
  return { version: LANDING_PAGES_CONFIG_VERSION, revision: current.revision + 1, pages, updatedAt, updatedBy };
}
