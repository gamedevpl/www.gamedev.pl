import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { registerCreatorCodeRoutes } from '../creation/creator-code.js';
import { registerCreatorSelfRoutes } from '../creation/creator-self-routes.js';
import { createSourceDeliveryService } from '../delivery/source-delivery.js';
import type { GamesStore } from '../delivery/games-store.js';
import { readOwnerShelfRecords } from '../creation/studio-shelf-records.js';
import { judgeShelfShadow } from '../creation/shelf-shadow.js';
import { largeShelfFixture, OWNER_UID } from './firestore-write-cost.fixture.js';

async function setup() {
  const { fake, store } = await largeShelfFixture();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    request.user = { uid: OWNER_UID } as typeof request.user;
  });
  const file = { path: 'game.ts', content: 'export const boot = 1;' };
  const gamesStore = {
    putStagedSourceFile: async () => ({ ...file, bytes: 22 }),
    getManifest: async () => null,
    getStagedSourceFiles: async () => [file],
    listStagedSources: async () => ({ files: [{ ...file, stagedBy: 'owner' }] }),
    putCandidateSources: async () => ({ version: 'candidate' }),
    clearStagedSources: async () => ({ cleared: 1 }),
  } as unknown as GamesStore;
  const sourceDelivery = createSourceDeliveryService({
    store,
    gamesStore,
    parseSpecTitle: () => null,
    sharedSourcesFromKitTree: () => ({}),
    runTypecheckPreflight: async () => {
      throw new Error('No kit in fixture');
    },
    typecheckPreflightMaxRefusals: 2,
  });
  await registerCreatorCodeRoutes(app, { store, gamesStore, sourceDelivery });
  await registerCreatorSelfRoutes(app, { store, now: Date.now, checkUserAccess: () => true, dailySubmissionQuota: 5 });
  const scans = vi.spyOn(store, 'listSubmissionsByOwner');
  return { app, fake, store, scans, file };
}

// Measured on the same fixture before the guard patched routine updates.
const before = { create: 1227, stage: 1232, deliver: 428, notify: 408, concurrent: 814 };

function budget(operation: keyof typeof before, reads: number, ceiling: number) {
  expect(reads, operation).toBeGreaterThan(0);
  expect(reads, operation).toBeLessThanOrEqual(ceiling);
  expect(reads * 10, operation).toBeLessThanOrEqual(before[operation]);
}

describe('Studio with 200 rounds on 100 games', () => {
  it('creates a submission and settles its slug', async () => {
    const { fake, store } = await largeShelfFixture();
    await store.createSubmission(20001, OWNER_UID, 'New');
    expect(await store.claimSubmissionSlug(20001, 'new-game', null)).toBe(true);
    budget('create', fake.billedReads(), 9);
    expect(await store.getShelf(OWNER_UID)).toMatchObject({ stale: true, rounds: [] });
  });

  it('opens a manual round with its base version, then delivers it', async () => {
    const { app, store, fake, file, scans } = await setup();
    try {
      const url = '/api/me/studio/games/game-0/sources';
      const stage = await app.inject({ method: 'PUT', url: url + '/stage', payload: { ...file, rebuild: false } });
      expect(stage.statusCode, stage.body).toBe(200);
      const id = stage.json().roundOpened;
      expect(id).toEqual(expect.any(Number));
      budget('stage', fake.billedReads(), 21);
      expect(await store.getSubmission(id)).toMatchObject({ slug: 'game-0', previewVersion: 'base' });
      fake.resetBilledReads();
      const deliver = await app.inject({
        method: 'POST',
        url: url + '/deliver',
        payload: { mode: 'publish', attestation: true },
      });
      expect(deliver.statusCode, deliver.body).toBe(200);
      expect(deliver.json()).toMatchObject({ accepted: true, version: 'candidate' });
      budget('deliver', fake.billedReads(), 25);
      expect(scans).not.toHaveBeenCalled();
      expect(await store.getSubmission(id)).toMatchObject({ deliveredVersion: 'candidate' });
    } finally {
      await app.close();
    }
  });

  it('notifies one job', async () => {
    const { fake, store, jobId } = await largeShelfFixture();
    await store.setSubmissionNotifiedStatus(jobId, 'needs_changes');
    budget('notify', fake.billedReads(), 3);
    const shelf = await store.getShelf(OWNER_UID);
    expect(shelf?.rounds.find((r) => r.jobId === jobId)?.lastNotifiedStatus).toBe('needs_changes');
    const owned = await store.listSubmissionsByOwner(OWNER_UID);
    expect(judgeShelfShadow(shelf, owned, 200, 200).verdict).toBe('match');
  });

  it('keeps the shelf warm through a sweep of eight notifications', async () => {
    const { fake, store, jobId } = await largeShelfFixture();
    for (let i = 0; i < 8; i++) await store.setSubmissionNotifiedStatus(jobId + i, 'needs_changes');
    expect(fake.billedReads()).toBe(24);
    fake.resetBilledReads();
    const records = await readOwnerShelfRecords(store, OWNER_UID, undefined, { fromDocument: true });
    expect(records.filter((r) => r.lastNotifiedStatus === 'needs_changes')).toHaveLength(8);
    expect(fake.billedReads()).toBe(2);
  });

  it('updates two jobs concurrently', async () => {
    const { fake, store, jobId } = await largeShelfFixture();
    await Promise.all([
      store.setSubmissionNotifiedStatus(jobId, 'needs_changes'),
      store.setSubmissionPreviewVersion(jobId + 1, 'next', 1),
    ]);
    budget('concurrent', fake.billedReads(), 9);
    expect(fake.billedReads()).toBe(9);
    expect(fake.billedWrites()).toBe(4);
    const shelf = await store.getShelf(OWNER_UID);
    expect(shelf?.rounds.find((r) => r.jobId === jobId)?.lastNotifiedStatus).toBe('needs_changes');
    expect(shelf?.rounds.find((r) => r.jobId === jobId + 1)?.previewVersion).toBe('next');
    expect(shelf).toMatchObject({ seq: 3, ownedCount: 200, sourceCount: 200 });
  });

  it('checks access only for active tips', async () => {
    const { app, fake } = await setup();
    try {
      const response = await app.inject({ method: 'GET', url: '/api/submissions/mine/active-count' });
      expect(response.json()).toEqual({ active: 1 });
      expect(fake.billedReads()).toBe(201);
    } finally {
      await app.close();
    }
  });
});
