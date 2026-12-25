import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from './catalog.js';

// Games this handle owns that were built outside Studio.
export function releasesOf(entries: readonly CatalogEntry[], handle: string | null | undefined): CatalogEntry[] {
  const own = handle?.toLowerCase();
  return own ? entries.filter((entry) => entry.standalone && entry.creatorHandle === own) : [];
}

export function releaseCover(entry: CatalogEntry): string | undefined {
  const shots = entry.media?.screenshots ?? [];
  const file = shots[defaultScreenshotIndex(shots)]?.file;
  return file ? catalogMediaUrl(entry.slug, file, 640) : undefined;
}
