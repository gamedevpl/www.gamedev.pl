// Link previews for shared game links: unfurlers never run the SPA.

import { attachCatalogEnrichment } from '../catalog/catalog-enricher.js';
import { publicGameSlug, storedGameSlug, type GamePublisherIdentity } from '@gamedevpl/contract';
import { catalogEntryFromSpec, type CatalogGameEntry } from '../catalog/github-client.js';
import { parseGamePublisher } from '../catalog/game-publisher.js';
import type { GamesStore } from '../delivery/games-store.js';
import { isGamePageSegment } from './game-page-segment.js';
import { canonicalAppBaseUrl } from './canonical-app-url.js';
import { isPublished } from './publication-state.js';
import { normalizePathname } from './spa-paths.js';
import type { Store } from './store.js';

const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const PLAY_PATH = /^\/(?:play|ay|ai|draft)\/([^/]+)$/;
// Drafts are never published; "unpublished" says nothing about them.
const DRAFT_PATH = /^\/draft\//;

// No lane publishes the slug: boot with 404, not a soft 404.
export const GAME_NOT_FOUND: unique symbol = Symbol('game-not-found');
// Behind the beta wall: crawlers get noindex, never an existence oracle.
export const GAME_WALLED: unique symbol = Symbol('game-walled');
const SLUG_ONLY = new RegExp(`^${SLUG}$`);
// Same shape as GAME_PAGE_PATTERN in spa-paths.ts.
const GAME_PAGE_PATH = new RegExp(`^/([a-z][a-z0-9_]{2,23})/(${SLUG})(?:/(?:board|review|releases|sources))?$`);

const SITE_NAME = 'gamedev.pl';
const DESCRIPTION_MAX = 200;

function decodedSlug(segment: string): string | null {
  try {
    const slug = decodeURIComponent(segment);
    return SLUG_ONLY.test(slug) ? storedGameSlug(slug) : null;
  } catch {
    return null;
  }
}

// The game a shareable path is about, else null.
export function shareableGameSlug(urlOrPath: string): string | null {
  const pathname = normalizePathname(urlOrPath);
  const play = pathname.match(PLAY_PATH);
  // Decoded before validation, as spa-paths.ts and the client router do.
  if (play?.[1]) return decodedSlug(play[1]);
  const page = pathname.match(GAME_PAGE_PATH);
  // `/studio/<token>` shares the shape; reserved words are never handles.
  if (!page?.[1] || !page[2]) return null;
  return isGamePageSegment(page[1]) ? storedGameSlug(page[2]) : null;
}

// A gameplay capture beats the opening, as on the game page.
export function previewScreenshotFile(entry: Pick<CatalogGameEntry, 'media'>): string | null {
  const screenshots = entry.media?.screenshots ?? [];
  return (screenshots.find((shot) => shot.name !== 'opening') ?? screenshots[0])?.file ?? null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clip(value: string, max: number): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export interface ShareMetaInput {
  landing?: { og?: string } | undefined;
  entry: Pick<CatalogGameEntry, 'slug' | 'title' | 'genre' | 'tagline' | 'media'>;
  // `https://host`, no trailing slash.
  origin: string;
  // The game's declared legal publisher, when it declares one.
  publisher?: GamePublisherIdentity | null;
}

// JSON inside <script>: `<` would let a value close the element.
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

// schema.org markup naming the legal publisher, for crawlers that verify ownership.
function publisherJsonLd(entry: ShareMetaInput['entry'], url: string, publisher: GamePublisherIdentity): string {
  return `<script type="application/ld+json">${scriptJson({
    '@context': 'https://schema.org',
    '@type': 'VideoGame',
    name: entry.title,
    url,
    author: { '@type': 'Organization', name: publisher.legalNameEn },
    publisher: {
      '@type': 'Organization',
      name: publisher.legalNameEn,
      legalName: publisher.legalName,
      alternateName: publisher.legalNameEn,
      taxID: publisher.registrationNumber,
      address: publisher.registeredAddress,
    },
  })}</script>`;
}

// Title and meta tags for one game, every value escaped.
export function renderShareMeta({ entry, origin, publisher = null, landing }: ShareMetaInput): {
  title: string;
  tags: string;
} {
  // Title and tagline are agent-authored: escape, never trust.
  const title = clip(`${entry.title} — ${SITE_NAME}`, 120);
  const description = clip(
    entry.tagline?.en || entry.tagline?.pl || `${entry.genre} · play in your browser`,
    DESCRIPTION_MAX,
  );
  const screenshot = previewScreenshotFile(entry);
  const slug = encodeURIComponent(publicGameSlug(entry.slug));
  const image = landing?.og
    ? `${origin}/api/games/${slug}/landing/og.png?v=${encodeURIComponent(landing.og)}`
    : screenshot
      ? `${origin}/api/games/${slug}/media/${encodeURIComponent(screenshot)}`
      : null;

  const url = `${origin}/${landing ? 'games' : 'play'}/${slug}`;
  const tags: Array<[attr: 'property' | 'name', key: string, value: string]> = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', SITE_NAME],
    ['property', 'og:title', entry.title],
    ['property', 'og:description', description],
    // The requested handle is unverified. Use stable platform paths.
    ['property', 'og:url', url],
    ['name', 'description', description],
    ['name', 'twitter:card', image ? 'summary_large_image' : 'summary'],
    ['name', 'twitter:title', entry.title],
    ['name', 'twitter:description', description],
  ];
  if (image) {
    const alt = landing?.og ? entry.title : `${entry.title} gameplay`;
    tags.push(['property', 'og:image', image], ['property', 'og:image:alt', alt]);
    tags.push(['name', 'twitter:image', image], ['name', 'twitter:image:alt', alt]);
    if (landing?.og) tags.push(['property', 'og:image:width', '1200'], ['property', 'og:image:height', '600']);
  }
  if (publisher) tags.push(['name', 'author', publisher.legalNameEn]);

  const metaTags = tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`);
  if (publisher) metaTags.push(publisherJsonLd(entry, url, publisher));
  return { title, tags: metaTags.join('\n    ') };
}

// Strips default home meta so game pages avoid duplicate tags.
const DEFAULT_SHARE_META = /\s*<meta\b[^>]*\b(?:name="(?:description|twitter:[^"]+)"|property="og:[^"]+")[^>]*\/?>/gi;

// Replaces the shell title and default meta with the game's.
export function injectShareMeta(indexHtml: string, meta: { title: string; tags: string }): string {
  const cleaned = indexHtml.replace(DEFAULT_SHARE_META, '');
  const block = `<title>${escapeHtml(meta.title)}</title>\n    ${meta.tags}`;
  if (/<title>[\s\S]*?<\/title>/.test(cleaned)) {
    return cleaned.replace(/<title>[\s\S]*?<\/title>/, () => block);
  }
  if (cleaned.includes('</head>')) return cleaned.replace('</head>', () => `${block}\n  </head>`);
  return cleaned;
}

export interface SharePreviewShellOptions {
  getLanding?: (slug: string, version?: string) => Promise<ShareMetaInput['landing']>;
  // The built shell, read once on first use.
  readIndexHtml: () => Promise<string>;
  getCatalogEntry: (slug: string) => Promise<CatalogGameEntry | null>;
  // Store-lane publications, used when the repo catalog lacks the slug.
  store?: Store;
  gamesStore?: Pick<GamesStore, 'getSourceFile' | 'getDerivedArtifact'>;
  // Only games a stranger can open; others would leak past the wall.
  isShareable: (slug: string) => Promise<boolean>;
  // False when the beta wall, not load shedding, hides the slug.
  isPastWall?: (slug: string) => Promise<boolean>;
  // Never the request Host header: a spoofed Host must not reach previews.
  origin?: string;
  now?: () => number;
}

// A preview's entry, plus a store-lane game's publisher.
interface PreviewGame {
  version?: string;
  entry: CatalogGameEntry;
  publisher: GamePublisherIdentity | null;
}

// A store-lane game's entry and declared publisher.
async function storePublishedGame(
  { store, gamesStore }: Pick<SharePreviewShellOptions, 'store' | 'gamesStore'>,
  slug: string,
): Promise<PreviewGame | typeof GAME_NOT_FOUND | null> {
  if (!store || !gamesStore) return null;
  const publication = await store.getPublication(slug);
  if (!isPublished(publication)) return GAME_NOT_FOUND;
  const [spec, media, gameJson] = await Promise.all([
    gamesStore.getSourceFile(slug, publication.currentVersion, 'SPEC.md'),
    gamesStore.getDerivedArtifact(slug, publication.currentVersion, 'media/metadata.json'),
    // A failed read drops the publisher markup, never the preview.
    gamesStore.getSourceFile(slug, publication.currentVersion, 'GAME.json').catch(() => null),
  ]);
  if (!spec) return null;
  const entry = catalogEntryFromSpec(slug, spec, (name) =>
    name === 'media/metadata.json' && media ? media.toString('utf8') : null,
  );
  return entry ? { entry, publisher: parseGamePublisher(gameJson), version: publication.currentVersion } : null;
}

export type SharePreview = string | typeof GAME_NOT_FOUND | typeof GAME_WALLED | null;

type PreviewData = PreviewGame | typeof GAME_NOT_FOUND | typeof GAME_WALLED | null;

const PREVIEW_TTL_MS = 60_000;
const PREVIEW_CACHE_MAX = 256;
// Cache misses read storage; rotating slugs must not buy more reads.
const PREVIEW_MISS_BUDGET = 60;

// The game's shell, a not-found or walled marker, or null.
export function createSharePreviewShell(options: SharePreviewShellOptions) {
  let shell: Promise<string> | null = null;
  const origin = options.origin ?? canonicalAppBaseUrl();
  const now = options.now ?? Date.now;
  // Bounds storage reads on this public path; misses are cached too.
  const cache = new Map<string, { data: PreviewData; expiresAt: number }>();
  let missesLeft = 0;
  let missWindowEndsAt = 0;
  const inFlight = new Map<string, Promise<PreviewData>>();

  // Repo misses fall through to storage, which the budget bounds.
  function spendMiss(): boolean {
    if (now() >= missWindowEndsAt) {
      missWindowEndsAt = now() + PREVIEW_TTL_MS;
      missesLeft = PREVIEW_MISS_BUDGET;
    }
    if (missesLeft <= 0) return false;
    missesLeft -= 1;
    return true;
  }

  async function lookup(slug: string): Promise<PreviewGame | typeof GAME_NOT_FOUND | null | undefined> {
    // Repo first, as the catalog, game page and media route resolve it.
    let repoFailed = false;
    const repo = await options.getCatalogEntry(slug).catch(() => {
      repoFailed = true;
      return null;
    });
    if (repo) return { entry: repo, publisher: null };
    // Undefined means over budget: answered plainly, never cached.
    if (!spendMiss()) return undefined;
    const stored = await storePublishedGame(options, slug);
    // A failed repo read is not a "no".
    return stored === GAME_NOT_FOUND && repoFailed ? null : stored;
  }

  async function load(slug: string): Promise<PreviewData | undefined> {
    const raw = await lookup(slug);
    if (!raw || raw === GAME_NOT_FOUND) return raw;
    // One game's tagline: one document, not the whole collection.
    const entry = await attachCatalogEnrichment(raw.entry, options.store);
    return { ...raw, entry };
  }

  async function preview(slug: string): Promise<PreviewData> {
    try {
      if (!(await options.isShareable(slug))) {
        return (await options.isPastWall?.(slug)) === false ? GAME_WALLED : null;
      }
      const cached = cache.get(slug);
      if (cached && cached.expiresAt > now()) return cached.data;
      // Concurrent requests for one slug share a render and one budget unit.
      const pending = inFlight.get(slug);
      if (pending) return await pending;
      const rendering = load(slug).then((data) => {
        if (data === undefined) return null;
        cache.delete(slug);
        if (cache.size >= PREVIEW_CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(slug, { data, expiresAt: now() + PREVIEW_TTL_MS });
        return data;
      });
      inFlight.set(slug, rendering);
      try {
        return await rendering;
      } finally {
        inFlight.delete(slug);
      }
    } catch {
      return null;
    }
  }

  return async (request: { url: string }): Promise<SharePreview> => {
    const slug = shareableGameSlug(request.url);
    if (!slug) return null;
    const result = await preview(slug);
    if (result === GAME_NOT_FOUND && DRAFT_PATH.test(normalizePathname(request.url))) return null;
    if (!result || typeof result === 'symbol') return result;
    // Never cache approval inside the catalog's separate TTL.
    try {
      shell ??= options.readIndexHtml().catch((error: unknown) => {
        shell = null;
        throw error;
      });
      const [index, landing] = await Promise.all([
        shell,
        options.getLanding?.(slug, result.version).catch(() => undefined),
      ]);
      return injectShareMeta(index, renderShareMeta({ ...result, origin, landing }));
    } catch {
      return null;
    }
  };
}
