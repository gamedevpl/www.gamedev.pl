import { describe, expect, it } from 'vitest';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { fakeFirestore } from './fake-firestore.js';

const IMPLEMENTATIONS: Array<[string, () => Store]> = [
  ['InMemoryStore', () => new InMemoryStore()],
  ['FirestoreStore(fake)', () => new FirestoreStore(fakeFirestore().db)],
];

describe.each(IMPLEMENTATIONS)('app play switches in creation limits: %s', (_name, makeStore) => {
  it('reads back every switch a patch set', async () => {
    const store = makeStore();
    const patch = {
      appPlayPublishedIosPaused: true,
      appPlayDraftsIosPaused: true,
      appPlayPublishedAndroidPaused: true,
      appPlayDraftsAndroidPaused: true,
    };
    await store.setCreationLimits(patch, 'operator');
    expect(await store.getCreationLimits()).toMatchObject(patch);
  });

  it('turns one lane back on and leaves the others alone', async () => {
    const store = makeStore();
    await store.setCreationLimits({ appPlayDraftsIosPaused: true, appPlayDraftsAndroidPaused: true }, 'operator');
    await store.setCreationLimits({ appPlayDraftsIosPaused: false, partyPaused: true }, 'operator');
    expect(await store.getCreationLimits()).toMatchObject({
      appPlayDraftsIosPaused: false,
      appPlayDraftsAndroidPaused: true,
      appPlayPublishedIosPaused: false,
      partyPaused: true,
    });
  });
});
