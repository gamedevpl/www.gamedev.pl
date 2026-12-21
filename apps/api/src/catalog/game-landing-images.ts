import type { PublishedListings } from '../store/slices/store-listings.js';
import { createHash } from 'node:crypto';
import { GAME_LANDING_SOURCE_FILE, type GameLandingImage } from '@gamedevpl/contract';
import type { GamesStore } from '../delivery/games-store.js';
import { landingImageBytes } from '../platform/landing-image.js';

export interface LandingMetadata extends PublishedListings {
  version: string;
  og?: string;
  favicon?: string;
}

export interface LandingSources {
  html: string;
  og?: string;
  favicon?: string;
  image: (path: GameLandingImage) => Promise<Buffer | null>;
}

// Published versions are immutable. Share the manifest lookup across routes.
export function landingFiles(store: GamesStore) {
  const versions = new Map<string, Promise<string[]>>();
  function paths(slug: string, version: string) {
    const key = slug + '/' + version;
    const cached = versions.get(key);
    if (cached) return cached;
    if (versions.size >= 256) versions.clear();
    const pending = store.getManifest(slug, version).then((manifest) => manifest?.sourceFiles ?? []);
    versions.set(key, pending);
    void pending.catch(() => versions.delete(key));
    return pending;
  }

  return async (slug: string, version: string) => {
    const files = await paths(slug, version);
    if (!files.includes(GAME_LANDING_SOURCE_FILE)) return undefined;
    const key = createHash('sha256').update(version).digest('hex');
    return {
      ...(files.includes('OG.png') ? { og: key } : {}),
      ...(files.includes('FAVICON.png') ? { favicon: key } : {}),
    };
  };
}

export async function storedLanding(
  store: GamesStore,
  slug: string,
  version: string,
  metadata: ReturnType<typeof landingFiles>,
): Promise<LandingSources | null> {
  const [html, images] = await Promise.all([
    store.getSourceFile(slug, version, GAME_LANDING_SOURCE_FILE),
    metadata(slug, version).catch(() => undefined),
  ]);
  if (!html) return null;
  return {
    html,
    ...images,
    async image(path) {
      if (!(path === 'OG.png' ? images?.og : images?.favicon)) return null;
      const content = await store.getSourceFile(slug, version, path);
      return content ? landingImageBytes(path, content) : null;
    },
  };
}

// A repository has no version manifest. Pin the validated bytes.
export async function repoLanding(read: (path: string) => Promise<string | null>): Promise<LandingSources | null> {
  async function optional(path: GameLandingImage) {
    try {
      const content = await read(path);
      if (!content) return null;
      const bytes = landingImageBytes(path, content);
      return { bytes, key: createHash('sha256').update(bytes).digest('hex') };
    } catch {
      return null;
    }
  }
  const [html, og, favicon] = await Promise.all([
    read(GAME_LANDING_SOURCE_FILE),
    optional('OG.png'),
    optional('FAVICON.png'),
  ]);
  if (!html) return null;
  return {
    html,
    ...(og && { og: og.key }),
    ...(favicon && { favicon: favicon.key }),
    image: async (path) => (path === 'OG.png' ? og : favicon)?.bytes ?? null,
  };
}
