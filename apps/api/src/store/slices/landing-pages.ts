import type { LandingPageEntry, LandingPagesConfig } from '../records/landing-pages.js';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Malformed rows drop out rather than allow an unknown slug.
export function normalizeLandingPages(value: unknown): Record<string, LandingPageEntry> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const pages: Record<string, LandingPageEntry> = {};
  for (const [slug, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!SLUG_PATTERN.test(slug) || typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Partial<LandingPageEntry>;
    pages[slug] = {
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
      updatedBy: typeof entry.updatedBy === 'string' ? entry.updatedBy : '',
    };
  }
  return pages;
}

export function withLandingPage(
  pages: Record<string, LandingPageEntry>,
  slug: string,
  allowed: boolean,
  updatedBy: string,
): LandingPagesConfig {
  if (!SLUG_PATTERN.test(slug)) throw new Error(`invalid slug: ${slug}`);
  const updatedAt = new Date().toISOString();
  const next = { ...pages };
  if (allowed) next[slug] = { updatedAt, updatedBy };
  else delete next[slug];
  return { pages: next, updatedAt, updatedBy };
}
