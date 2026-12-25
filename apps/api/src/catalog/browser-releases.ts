import { createHash } from 'node:crypto';
import { CATALOG_ORIENTATIONS, CATALOG_TOUCH_VALUES, type CatalogEntry } from '@gamedevpl/contract';
import { z } from 'zod';
import { validateHandleShape } from '../platform/creator-profile.js';
import type { SnapshotGame, SnapshotMedia } from './game-snapshot.js';

export const RELEASE_POINTER = 'browser-releases/current.sha256';
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1).max(2048);
const localized = z.strictObject({ en: text, pl: text });
const release = z.strictObject({
  slug: z
    .string()
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: text,
  controls: text,
  genre: text,
  orientation: z.enum(CATALOG_ORIENTATIONS),
  touch: z.enum(CATALOG_TOUCH_VALUES),
  saves: z.literal('player').nullable(),
  coverName: text,
  // Absent keeps the demo under the platform's name.
  creatorHandle: z
    .string()
    .refine((handle) => handle === handle.toLowerCase() && validateHandleShape(handle) === null)
    .optional(),
  tagline: localized,
  description: localized,
  hashes: z.strictObject({
    'bundle.html': digest,
    'LANDING.html': digest,
    'OG.png': digest,
    'FAVICON.png': digest,
    'cover.png': digest,
  }),
});
const manifest = z.strictObject({ version: z.literal(1), releases: z.array(release).max(100) });
type BrowserRelease = z.infer<typeof release>;

// What the reviewed registry adds to a snapshot reader.
export interface BrowserReleaseReader {
  // Undefined delegates to the repo.
  releaseFiles?(slug: string): Promise<((path: string) => Promise<string | null>) | undefined>;
  releasesBy?(handle: string): Promise<CatalogEntry[]>;
}
type ReadObject = (name: string) => Promise<Buffer | null>;

export function parseReleaseManifest(bytes: Buffer) {
  if (bytes.length > 1024 * 1024) throw new Error('Oversized browser release manifest');
  const { releases } = manifest.parse(JSON.parse(bytes.toString('utf8')));
  if (new Set(releases.map((game) => game.slug)).size !== releases.length)
    throw new Error('Duplicate browser release slug');
  return releases;
}

// Only catalog fields cross the public API boundary.
function catalogEntry(game: BrowserRelease): CatalogEntry {
  const { slug, title, controls, genre, orientation, touch, saves, tagline, creatorHandle } = game;
  return {
    slug,
    title,
    controls,
    genre,
    orientation,
    touch,
    saves,
    tagline,
    status: 'published',
    world: null,
    multiplayer: null,
    sensing: null,
    editor: null,
    submittedBy: creatorHandle ?? 'gamedev-platform',
    ...(creatorHandle ? { creatorHandle } : {}),
    standalone: true,
    media: { screenshots: [{ name: game.coverName, file: 'cover.png' }], video: null },
  };
}

async function verified(read: ReadObject, name: string, hash: string) {
  const bytes = await read(name);
  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== hash)
    throw new Error('Missing or invalid browser release object');
  return bytes;
}

function releaseReader(releases: BrowserRelease[], read: ReadObject) {
  const games = new Map(releases.map((game) => [game.slug, game]));
  function asset(game: BrowserRelease, name: keyof BrowserRelease['hashes']) {
    const hash = game.hashes[name];
    return verified(read, 'browser-releases/' + game.slug + '/' + hash, hash);
  }
  return {
    has: (slug: string) => games.has(slug),
    catalog(entries: CatalogEntry[] | null) {
      if (!entries || !games.size) return entries;
      return [...entries.filter((entry) => !games.has(entry.slug)), ...releases.map(catalogEntry)];
    },
    by: (handle: string) => releases.filter((game) => game.creatorHandle === handle).map(catalogEntry),
    async game(slug: string): Promise<SnapshotGame | null> {
      const game = games.get(slug);
      if (!game) return null;
      const html = await asset(game, 'bundle.html');
      return { slug, title: game.title, html: html.toString('utf8') };
    },
    async media(slug: string, name: string): Promise<SnapshotMedia | null> {
      const game = games.get(slug);
      if (!game || name !== 'cover.png') return null;
      return { body: await asset(game, name), contentType: 'image/png' };
    },
    pageFiles(slug: string) {
      const game = games.get(slug);
      if (!game) return undefined;
      // Keep HTML and both images on one immutable release.
      return async (name: string) => {
        if (name === 'GAME.json') return JSON.stringify({ description: game.description });
        if (name === 'LANDING.html') return (await asset(game, name)).toString('utf8');
        if (name === 'OG.png' || name === 'FAVICON.png') return (await asset(game, name)).toString('base64');
        return null;
      };
    },
  };
}

export function releaseRegistry(
  options: { bucket: string; releasesBucket?: string },
  readObject: (name: string, bucket: string) => Promise<Buffer | null>,
  now: () => number,
  ttlMs: number,
) {
  const bucket = options.releasesBucket?.trim();
  if (bucket === options.bucket) throw new Error('Browser releases require a separate bucket');
  const read = bucket ? (name: string) => readObject(name, bucket) : undefined;
  const empty = releaseReader([], async () => null);
  type Reader = typeof empty;
  let cache: { hash: string; reader: Reader; expiresAt: number } | undefined;
  let pending: Promise<Reader> | undefined;

  async function load(get: ReadObject) {
    const pointer = await get(RELEASE_POINTER);
    const hash = digest.parse(pointer?.toString('utf8'));
    const reader =
      cache?.hash === hash
        ? cache.reader
        : releaseReader(
            parseReleaseManifest(await verified(get, 'browser-releases/manifests/' + hash + '.json', hash)),
            get,
          );
    cache = { hash, reader, expiresAt: now() + ttlMs };
    return reader;
  }

  return async (fresh = false) => {
    if (!read) return empty;
    if (!fresh && cache && cache.expiresAt > now()) return cache.reader;
    pending ??= load(read)
      .catch((error: unknown) => {
        // Hide demos during outages without disabling ordinary snapshots.
        cache = { hash: '', reader: empty, expiresAt: now() + Math.min(ttlMs, 5000) };
        console.warn('Browser release registry unavailable');
        throw error;
      })
      .finally(() => {
        pending = undefined;
      });
    if (fresh) return pending;
    return pending.catch(() => empty);
  };
}

export function releaseReads(releases: ReturnType<typeof releaseRegistry>): Required<BrowserReleaseReader> {
  return {
    releaseFiles: async (slug) => (await releases()).pageFiles(slug),
    releasesBy: async (handle) => (await releases()).by(handle),
  };
}

// The game's owner, else the account a release is credited to.
export async function pageOwner<User>(
  store: Record<'getUser' | 'getUserByHandle', (id: string) => Promise<User | null>>,
  owner: { kind: 'creator'; uid: string } | { kind: 'platform' },
  entry: CatalogEntry | null,
): Promise<User | null> {
  if (owner.kind === 'creator') return store.getUser(owner.uid);
  return entry?.standalone && entry.creatorHandle ? store.getUserByHandle(entry.creatorHandle) : null;
}
