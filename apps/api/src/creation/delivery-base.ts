// The stored build a Code-surface delivery merges staged files onto.

import type { GamesStore, VersionManifest } from '../delivery/games-store.js';

type BaseStore = Pick<GamesStore, 'getManifest' | 'getSourceFile' | 'listVersions'>;

export type DeliveryBase = {
  manifest: VersionManifest | null;
  files: Map<string, string>;
  missing: string[];
};

const PAGE = 20;

// Someone else's proposal shares the slug, not its history.
function isForeignProposal(row: VersionManifest): boolean {
  return row.deliveryMode === 'proposal' && !row.adopted;
}

// The game's own builds, newest first.
export async function listOwnVersions(
  gamesStore: Pick<GamesStore, 'listVersions'>,
  slug: string,
  options: { limit: number; before?: string },
): Promise<VersionManifest[]> {
  const own: VersionManifest[] = [];
  const page = Math.max(options.limit, PAGE);
  let before = options.before;
  for (;;) {
    const rows = await gamesStore.listVersions(slug, { limit: page, before });
    own.push(...rows.filter((row) => !isForeignProposal(row)));
    if (own.length >= options.limit || rows.length < page) return own.slice(0, options.limit);
    before = rows.at(-1)!.version;
  }
}

// A named base must still be the newest own build.
export async function isNewestBuild(gamesStore: BaseStore, slug: string, baseVersion: string): Promise<boolean> {
  return (await listOwnVersions(gamesStore, slug, { limit: 1 }))[0]?.version === baseVersion;
}

export async function readDeliveryBase(
  gamesStore: BaseStore,
  slug: string,
  version: string | null,
): Promise<DeliveryBase> {
  const files = new Map<string, string>();
  const missing: string[] = [];
  const manifest = version ? await gamesStore.getManifest(slug, version) : null;
  if (!version || !manifest) return { manifest: null, files, missing };
  const contents = await Promise.all(manifest.sourceFiles.map((path) => gamesStore.getSourceFile(slug, version, path)));
  for (const [index, path] of manifest.sourceFiles.entries()) {
    const content = contents[index];
    if (typeof content === 'string') files.set(path, content);
    else missing.push(path);
  }
  return { manifest, files, missing };
}
