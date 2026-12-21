import { createHash } from 'node:crypto';
import type { CatalogEntry } from '@gamedevpl/contract';
import type { SnapshotGame, SnapshotMedia } from './game-snapshot.js';

type Asset = 'bundle.html' | 'LANDING.html' | 'OG.png' | 'FAVICON.png' | 'cover.png';
export interface BrowserRelease {
  entry: CatalogEntry;
  description: { en: string; pl: string };
  hashes: Record<Asset, string>;
}

// Only reviewed builds. Requests and bucket listings cannot add games.
export const browserReleases: readonly BrowserRelease[] = [
  {
    entry: {
      slug: 'winter-command',
      title: 'Winter Command',
      status: 'published',
      controls: 'Mouse or touch to issue orders. P to pause.',
      genre: 'Strategy',
      orientation: 'adaptive',
      touch: 'native',
      saves: 'player',
      world: null,
      multiplayer: null,
      sensing: null,
      editor: null,
      submittedBy: 'gamedev-platform',
      media: { screenshots: [{ name: 'F2', file: 'cover.png' }], video: null },
      tagline: {
        en: 'Three mechs. One trench. Hold it for 15 seconds.',
        pl: 'Trzy mechy, jeden okop. Utrzymaj go przez 15 sekund.',
      },
    },
    description: {
      en: 'Command the assault on F2 in this real-time tactics demo. Send your mechs to support the infantry or hunt enemy walkers. Capture the trench and hold it for 15 seconds.',
      pl: 'Dowodzisz szturmem na F2 w demie taktycznej gry czasu rzeczywistego. Wyślij mechy do wsparcia piechoty albo na polowanie. Zdobądź okop i utrzymaj go przez 15 sekund.',
    },
    hashes: {
      'bundle.html': 'c268c424c2680aa00cc2e3ac8f93d44d7af544977399f046c8e5c31cb76ba257',
      'LANDING.html': '1b2d32ef9a6f939c6570a93039428cabc0219bc7a953d6a4328037529e8e8cad',
      'OG.png': '8b87a432b567e7603e95f45a85c615df3bf6e3d9bec3f62a97f992ac4a5dde7c',
      'FAVICON.png': '50c35026d5fd649b4ed0f07164b2ca0b4bbe7783b9399e4e96696b3076c30ff8',
      'cover.png': '360878b1b3b7a20b4295b6b060cbdc64018fabb122282de94799fbe15d8b059f',
    },
  },
];

export function releaseReader(releases: readonly BrowserRelease[], read: (name: string) => Promise<Buffer | null>) {
  const games = new Map(releases.map((release) => [release.entry.slug, release]));
  async function asset(game: BrowserRelease, name: Asset) {
    const hash = game.hashes[name];
    const bytes = await read('browser-releases/' + game.entry.slug + '/' + hash);
    if (!bytes || createHash('sha256').update(bytes).digest('hex') !== hash)
      throw new Error('Missing or invalid browser release asset: ' + name);
    return bytes;
  }
  return {
    has: (slug: string) => games.has(slug),
    catalog(entries: CatalogEntry[] | null) {
      if (!entries || !games.size) return entries;
      return [...entries.filter((entry) => !games.has(entry.slug)), ...releases.map(({ entry }) => ({ ...entry }))];
    },
    async game(slug: string): Promise<SnapshotGame | null> {
      const release = games.get(slug);
      if (!release) return null;
      const html = await asset(release, 'bundle.html');
      return { slug, title: release.entry.title, html: html.toString('utf8') };
    },
    async media(slug: string, name: string): Promise<SnapshotMedia | null> {
      const release = games.get(slug);
      if (!release || name !== 'cover.png') return null;
      return { body: await asset(release, name), contentType: 'image/png' };
    },
    async pageFile(slug: string, name: string) {
      const release = games.get(slug);
      if (!release) return null;
      if (name === 'GAME.json') return JSON.stringify({ description: release.description });
      if (name === 'LANDING.html') return (await asset(release, name)).toString('utf8');
      if (name === 'OG.png' || name === 'FAVICON.png') return (await asset(release, name)).toString('base64');
      return null;
    },
  };
}
