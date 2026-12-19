import type { LandingPageEntry, LandingPagesConfig } from '../records/landing-pages.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LANDING_SHA256_PATTERN = /^[0-9a-f]{64}$/;

// Malformed rows drop out rather than serve an unknown page.
export function normalizeLandingPages(value: unknown): Record<string, LandingPageEntry> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const pages: Record<string, LandingPageEntry> = {};
  for (const [slug, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!SLUG_PATTERN.test(slug) || typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Partial<LandingPageEntry>;
    if (typeof entry.sha256 !== 'string' || !LANDING_SHA256_PATTERN.test(entry.sha256)) continue;
    pages[slug] = {
      sha256: entry.sha256,
      bytes: typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) ? entry.bytes : 0,
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
      updatedBy: typeof entry.updatedBy === 'string' ? entry.updatedBy : '',
    };
  }
  return pages;
}

export function withLandingPage(
  pages: Record<string, LandingPageEntry>,
  slug: string,
  entry: Omit<LandingPageEntry, 'updatedAt' | 'updatedBy'> | null,
  updatedBy: string,
): LandingPagesConfig {
  if (!SLUG_PATTERN.test(slug)) throw new Error(`invalid slug: ${slug}`);
  if (entry && !LANDING_SHA256_PATTERN.test(entry.sha256)) throw new Error('invalid landing sha256');
  const updatedAt = new Date().toISOString();
  const next = { ...pages };
  if (entry) next[slug] = { sha256: entry.sha256, bytes: entry.bytes, updatedAt, updatedBy };
  else delete next[slug];
  return { pages: next, updatedAt, updatedBy };
}
