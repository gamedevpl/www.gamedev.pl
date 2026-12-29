import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sourceObjectBytes } from './source-file-bytes.js';
import type { GamesStore, VersionManifest } from './games-store.js';

export const MATERIALIZE_CONCURRENCY = 20;

export async function materializeCandidate(
  store: GamesStore,
  manifest: VersionManifest,
  gameDir: string,
  concurrency = MATERIALIZE_CONCURRENCY,
): Promise<void> {
  if (manifest.sourceFiles.some((file) => path.posix.normalize(file.replaceAll('\\', '/')) === 'EDITOR.ts')) {
    throw new Error('Untrusted deliveries must use compiled EDITOR.json; EDITOR.ts is refused');
  }
  await rm(gameDir, { recursive: true, force: true });
  await mkdir(gameDir, { recursive: true });
  await writeFile(path.join(gameDir, '.untrusted-delivery'), '', 'utf8');

  const files = manifest.sourceFiles;
  if (files.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), files.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < files.length) {
        const relative = files[cursor++];
        const content = await store.getSourceFile(manifest.slug, manifest.version, relative);
        if (content === null) throw new Error(`version ${manifest.version} claims ${relative}, which is not stored`);
        const target = path.join(gameDir, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, sourceObjectBytes(relative, content));
      }
    }),
  );
}
