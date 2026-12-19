import { readFile } from 'node:fs/promises';
import { createInMemoryLandingStore, type LandingStore } from './landing-store.js';
import type { InMemoryStore } from './store.js';

// Dev only: DEV_LANDINGS=slug=/abs/landing.html uploads and approves each file.
export async function seedDevLandings(store: InMemoryStore, spec: string): Promise<LandingStore> {
  const landingStore = createInMemoryLandingStore();
  for (const pair of spec.split(',')) {
    const [slug, path] = pair.split('=').map((part) => part.trim());
    if (!slug || !path) continue;
    const { sha256, bytes } = await landingStore.putLanding(slug, await readFile(path));
    await store.setLandingPage(slug, { sha256, bytes }, 'dev-seed');
  }
  return landingStore;
}
