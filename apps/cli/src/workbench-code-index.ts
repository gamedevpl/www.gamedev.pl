import { gameSourcePath } from './source-project.js';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { pathInside } from './checkout-sync.js';
import {
  codeFileAllowed,
  codeFileRevision,
  codeProjectId,
  codeStoragePath,
  isWasmCodePath,
  MAX_WASM_CODE_BYTES,
  type CodeCheckout,
} from './workbench-code-files.js';

export async function readCodeIndex(checkout: CodeCheckout) {
  const root = await realpath(checkout.root);
  const files: { path: string; revision: string; readOnly: boolean }[] = [];
  let visited = 0;
  let bytes = 0n;
  const safe = async (path: string) => {
    const storagePath = codeStoragePath(root, path);
    const absolute = pathInside(root, storagePath);
    let current = root;
    for (const part of storagePath.split('/')) {
      current = join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw Error('Symbolic link');
    }
    return absolute;
  };
  const walk = async (path: string) => {
    if (path.split('/').length > 20) throw Error('Project tree exceeds editor limits');
    let entries;
    try {
      entries = await readdir(await safe(path), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (++visited > 20_000) throw Error('Project tree exceeds editor limits');
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const next = `${path}/${entry.name}`;
      if (entry.isDirectory()) await walk(next);
      else if (entry.isFile() && codeFileAllowed(checkout, next)) {
        let stat;
        try {
          stat = await lstat(await safe(next), { bigint: true });
        } catch {
          continue;
        }
        const maxBytes = isWasmCodePath(checkout, next) ? BigInt(MAX_WASM_CODE_BYTES) : 1_000_000n;
        if (!stat.isFile() || stat.nlink !== 1n || stat.size > maxBytes) continue;
        bytes += stat.size;
        if (files.length >= 2000 || bytes > 16_000_000n) throw Error('Project exceeds editor limits');
        files.push({ path: next, revision: codeFileRevision(stat), readOnly: next.startsWith('shared/') });
      }
    }
  };
  codeProjectId(checkout);
  await walk(gameSourcePath(checkout.root, checkout.slug));
  await walk('shared');
  return { projectId: codeProjectId(checkout), files };
}
