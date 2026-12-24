// The stored build a Code-surface delivery merges staged files onto.

import type { GamesStore, VersionManifest } from '../delivery/games-store.js';

type BaseStore = Pick<GamesStore, 'getManifest' | 'getSourceFile' | 'listVersions'>;

export type DeliveryBase = {
  manifest: VersionManifest | null;
  files: Map<string, string>;
  missing: string[];
};

// A named base must still be the newest stored build.
export async function isNewestBuild(gamesStore: BaseStore, slug: string, baseVersion: string): Promise<boolean> {
  return (await gamesStore.listVersions(slug, { limit: 1 }))[0]?.version === baseVersion;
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
