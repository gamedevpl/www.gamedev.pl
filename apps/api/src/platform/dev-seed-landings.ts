import { readFile } from 'node:fs/promises';
import type { InMemoryStore } from './store.js';

// Dev only: DEV_LANDINGS=slug=/abs/file allows the slug, serves that file.
export async function seedDevLandings(
  store: InMemoryStore,
  spec: string,
): Promise<(slug: string) => Promise<string | null>> {
  const files = new Map<string, string>();
  for (const pair of spec.split(',')) {
    const [slug, path] = pair.split('=').map((part) => part.trim());
    if (!slug || !path) continue;
    files.set(slug, path);
    await store.setLandingPage(slug, true, 'dev-seed');
  }
  return async (slug) => {
    const path = files.get(slug);
    return path ? readFile(path, 'utf8') : null;
  };
}
