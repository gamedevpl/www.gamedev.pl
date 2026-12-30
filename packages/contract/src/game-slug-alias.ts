// Stored slug to public URL slug; see docs/game-landings.md.
export const PUBLIC_GAME_SLUGS: Readonly<Record<string, string>> = {
  'transport-tycoon-remake': 'sunny-transport',
};

const PUBLIC_BY_STORED: ReadonlyMap<string, string> = new Map(Object.entries(PUBLIC_GAME_SLUGS));
const STORED_BY_PUBLIC: ReadonlyMap<string, string> = new Map(
  Object.entries(PUBLIC_GAME_SLUGS).map(([stored, pub]) => [pub, stored]),
);

// The slug to put in a URL for a stored slug.
export function publicGameSlug(slug: string): string {
  return PUBLIC_BY_STORED.get(slug) ?? slug;
}

// The stored slug a URL segment names, else the segment.
export function storedGameSlug(segment: string): string {
  return STORED_BY_PUBLIC.get(segment) ?? segment;
}

// True for a stored slug that has a different public address.
export function hasPublicGameSlug(slug: string): boolean {
  return PUBLIC_BY_STORED.has(slug);
}

// True for a public slug, which no new game may take.
export function isPublicGameSlug(segment: string): boolean {
  return STORED_BY_PUBLIC.has(segment);
}
