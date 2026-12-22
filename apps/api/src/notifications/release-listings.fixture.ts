import { releaseMarkets } from '@gamedevpl/contract';
import { expect } from 'vitest';
import type { FirestoreStore, InMemoryStore } from '../platform/store.js';

export const slug = 'sample-game';

export async function enableStores(store: InMemoryStore | FirestoreStore, now: number, markets = releaseMarkets) {
  for (const market of markets) {
    expect(
      await store.releaseAlerts.updateListing(slug + '.' + market, {
        action: 'edit',
        by: 'g:owner',
        at: now,
        revision: 0,
        mode: 'upcoming',
        url: null,
      }),
    ).toMatchObject({ revision: 1 });
  }
}
