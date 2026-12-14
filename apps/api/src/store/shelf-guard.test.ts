import { describe, expect, it, vi } from 'vitest';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { beginReadTally } from './read-meter.js';
import { fakeFirestore } from './fake-firestore.js';
import { createGuardedFirestore, FieldValue } from './shelf-guard-firestore.js';
import { SHELF_VERSION, type ShelfDocument } from './records/shelf.js';
import { documentAnswersAlone } from '../creation/shelf-source.js';

// Each case runs a store method; claimSeal invalidates nothing itself.

// The rival-claimant case #1416 later covered in the slice; kept as a backstop.
const IMPLEMENTATIONS: Array<[string, () => Store]> = [
  ['InMemoryStore', () => new InMemoryStore()],
  ['FirestoreStore(fake)', () => new FirestoreStore(fakeFirestore().db)],
];

async function shelfIsServable(store: Store, ownerUid: string): Promise<boolean> {
  return documentAnswersAlone(await store.getShelf(ownerUid));
}

// The derived-only shape: a slug with no gameAccess row.
async function dropAccess(store: Store, slug: string): Promise<void> {
  const memory = store as unknown as { gameAccessStore?: { access?: Map<string, unknown> } };
  if (memory.gameAccessStore?.access instanceof Map) {
    memory.gameAccessStore.access.delete(slug);
    return;
  }
  const firestore = store as unknown as {
    db: { collection: (name: string) => { doc: (id: string) => { delete: () => Promise<unknown> } } };
  };
  await firestore.db.collection('gameAccess').doc(slug).delete();
}

// claimSeal only fires on a round already offered for review.
async function readyForReview(store: Store, jobId: number, ownerUid: string, slug: string): Promise<void> {
  await store.createSubmission(jobId, ownerUid, 'Sealed');
  await store.setSubmissionSlug(jobId, slug);
  await store.setSubmissionPreviewVersion(jobId, 'v1');
  const at = new Date().toISOString();
  await store.recordJobTransition(jobId, { to: 'ready_for_review', at, by: 'agent', reason: 'delivered' });
}

// A shared game, whose row the co-editor sees too.
async function shareWithEditor(store: Store, slug: string, ownerUid: string, editorUid: string): Promise<void> {
  await store.upsertUser({ uid: ownerUid });
  await store.upsertUser({ uid: editorUid });
  const at = new Date().toISOString();
  await store.ensureGameAccess(slug, ownerUid, at, at);
  const code = (await store.ensureRecipientCode(editorUid, at))!;
  await store.createEditorInvitation(slug, ownerUid, editorUid, at, code);
  const invite = (await store.getEditorInvite(slug, editorUid, at))!;
  await store.acceptEditorInvitation(slug, editorUid, at, invite.inviteId);
}

// A built shelf is the precondition; without it nothing is being invalidated.
async function withBuiltShelf(store: Store, ownerUid: string): Promise<void> {
  await store.rebuildShelf(ownerUid);
  expect(await shelfIsServable(store, ownerUid)).toBe(true);
}

for (const [implName, makeStore] of IMPLEMENTATIONS) {
  describe(`shelf guard: ${implName}`, () => {
    it('never serves the old state when claimSeal moves a round', async () => {
      const store = makeStore();
      await readyForReview(store, 1, 'g:owner', 'sealed-game');
      await withBuiltShelf(store, 'g:owner');

      // Writes `state`, which the shelf mirrors; nothing on this path invalidates.
      expect(await store.claimSeal(1, new Date().toISOString())).not.toBeNull();

      const shelf = await store.getShelf('g:owner');
      if (store instanceof FirestoreStore) expect(shelf?.rounds[0]?.state).toBe('building');
      else expect(shelf?.stale).toBe(true);
    });

    it('leaves the shelf servable when the write touches no mirrored field', async () => {
      const store = makeStore();
      await store.createSubmission(2, 'g:owner', 'Quiet');
      await withBuiltShelf(store, 'g:owner');

      // A counter is invisible to a shelf reader; tombstoning it wastes.
      await store.setSubmissionClarificationCount(2, 3);

      expect(await shelfIsServable(store, 'g:owner')).toBe(true);
    });

    it('invalidates a rival claimant when access is created for another owner', async () => {
      const store = makeStore();
      await store.createSubmission(3, 'g:rival', 'Rival');
      await store.setSubmissionSlug(3, 'shared-name');
      await dropAccess(store, 'shared-name');
      await withBuiltShelf(store, 'g:rival');

      // Canonical access for another owner drops the rival's row.
      const at = new Date().toISOString();
      await store.ensureGameAccess('shared-name', 'g:owner', at, at);

      expect(await shelfIsServable(store, 'g:rival')).toBe(false);
    });

    it('invalidates a co-editor when a round lands on a shared game', async () => {
      const store = makeStore();
      await readyForReview(store, 6, 'g:owner', 'shared-seal');
      await shareWithEditor(store, 'shared-seal', 'g:owner', 'g:editor');
      await withBuiltShelf(store, 'g:editor');

      // The co-editor's own count never moves; only this catches it.
      expect(await store.claimSeal(6, new Date().toISOString())).not.toBeNull();

      expect(await shelfIsServable(store, 'g:editor')).toBe(false);
    });
  });
}

describe('Firestore single-round updates', () => {
  const uid = 'g:owner';
  const at = '2026-03-01T10:00:00.000Z';
  async function setup() {
    const fake = fakeFirestore();
    const store = new FirestoreStore(fake.db);
    await readyForReview(store, 1, uid, 'sky');
    await withBuiltShelf(store, uid);
    const shelf = (await store.getShelf(uid))!;
    const db = createGuardedFirestore(fake.db);
    const ref = db.collection('submissions').doc('1');
    return { store, shelf, db, ref, fake };
  }

  it.each<[string, Partial<ShelfDocument>]>([
    ['stale', { stale: true }],
    ['truncated', { truncated: true }],
    ['wrong version', { version: SHELF_VERSION - 1 }],
    ['missing count', { ownedCount: undefined }],
    ['wrong count', { sourceCount: 2 }],
    ['wrong author count', { ownedCount: 0 }],
    ['unsequenced', { seq: undefined }],
    ['missing job', { rounds: [], sourceCount: 0 }],
  ])('tombstones a %s shelf until rebuilt', async (_, patch) => {
    const { store, shelf, fake } = await setup();
    fake.docs.set(`shelves/${uid}`, { ...shelf, ...patch });
    await store.setSubmissionPreviewVersion(1, 'v2');
    expect(await store.getShelf(uid)).toMatchObject({
      stale: true,
      rounds: [],
      seq: (('seq' in patch ? patch.seq : shelf.seq) ?? 0) + 1,
    });
    await withBuiltShelf(store, uid);
    expect((await store.getShelf(uid))?.rounds[0]?.previewVersion).toBe('v2');
  });

  it('does not insert into an absent shelf or a mismatched round', async () => {
    const { store, shelf } = await setup();
    await store.deleteShelf(uid);
    const tally = beginReadTally();
    await store.setSubmissionNotifiedStatus(1, 'building');
    expect(tally.notes?.shelfPatchFallback).toBe('unusable');
    expect(await store.getShelf(uid)).toMatchObject({ seq: 1, stale: true, rounds: [] });
    await store.putShelf(uid, { ...shelf, rounds: [{ ...shelf.rounds[0]!, slug: 'another' }] });
    await store.setSubmissionTitle(1, 'New');
    expect(tally.notes?.shelfPatchFallback).toBe('mismatch');
    expect(await store.getShelf(uid)).toMatchObject({ stale: true, rounds: [] });
  });

  it('patches both version fields and fences an older full rebuild', async () => {
    const { store, shelf, fake } = await setup();
    const generation = (await store.getSubmission(1))!.roundGeneration;
    fake.resetBilledReads();
    const tally = beginReadTally();
    await store.setSubmissionDeliveredVersion(1, 'v2', generation);
    expect(tally.notes?.shelfPatchFallback).toBeUndefined();
    expect(fake.billedReads()).toBe(3);
    const next = (await store.getShelf(uid))!;
    expect(next).toMatchObject({ seq: shelf.seq! + 1, sourceCount: 1, ownedCount: 1, version: SHELF_VERSION });
    expect(next.rounds).toEqual([{ ...shelf.rounds[0], previewVersion: 'v2', deliveredVersion: 'v2' }]);
    expect(await store.putShelfIfUnchanged(uid, shelf, shelf.seq!)).toBe(false);
    await store.setSubmissionDeliveredVersion(1, 'v2');
    expect(await store.getShelf(uid)).toEqual(next);
    await expect(store.setSubmissionDeliveredVersion(1, 'v3', 99)).rejects.toMatchObject({ statusCode: 401 });
    expect(await store.getShelf(uid)).toEqual(next);
  });

  it('does not patch after erasure, even while the old round still exists', async () => {
    const { store } = await setup();
    await store.beginAccountErasure(uid, at);
    await store.setSubmissionPreviewVersion(1, 'v2');
    expect(await store.rebuildShelf(uid)).toBe(false);
    expect(await store.getShelf(uid)).toMatchObject({ stale: true, rounds: [] });
  });

  it('tombstones the author and co-editors even for an unread delete', async () => {
    const { db, store, ref } = await setup();
    await shareWithEditor(store, 'sky', uid, 'g:editor');
    await withBuiltShelf(store, 'g:editor');
    await db.runTransaction(async (tx) => {
      tx.delete(ref);
    });
    for (const member of [uid, 'g:editor']) {
      expect(await store.getShelf(member)).toMatchObject({ rounds: [], stale: true });
      await withBuiltShelf(store, member);
      expect((await store.getShelf(member))?.rounds).toEqual([]);
    }
  });

  it('gives a membership change priority over a title patch in the same transaction', async () => {
    const { db, store, ref } = await setup();
    await shareWithEditor(store, 'sky', uid, 'g:editor');
    await withBuiltShelf(store, 'g:editor');
    await db.runTransaction(async (tx) => {
      await tx.get(ref);
      tx.update(ref, { title: 'New' });
      tx.update(db.collection('gameAccess').doc('sky'), { memberUids: [uid], editorUids: [] });
    });
    for (const member of [uid, 'g:editor'])
      expect(await store.getShelf(member)).toMatchObject({ rounds: [], stale: true });
    await withBuiltShelf(store, 'g:editor');
    expect((await store.getShelf('g:editor'))?.rounds).toEqual([]);
  });

  it('invalidates both sides of a slug or author change', async () => {
    const { db, store, ref } = await setup();
    await shareWithEditor(store, 'sky', uid, 'g:editor');
    await store.ensureGameAccess('sea', 'g:other', at, at);
    await withBuiltShelf(store, 'g:other');
    await db.runTransaction(async (tx) => {
      await tx.get(ref);
      tx.update(ref, { slug: 'sea', ownerUid: 'g:other' });
    });
    for (const member of [uid, 'g:editor', 'g:other'])
      expect(await store.getShelf(member)).toMatchObject({ rounds: [], stale: true });
  });

  it('refuses to patch when canonical membership is unknown', async () => {
    const { store } = await setup();
    await dropAccess(store, 'sky');
    await store.setSubmissionTitle(1, 'Changed');
    expect(await store.getShelf(uid)).toMatchObject({ stale: true, rounds: [] });
    await withBuiltShelf(store, uid);
    expect((await store.getShelf(uid))?.rounds[0]?.title).toBe('Changed');
  });

  it('leaves both shelves unservable if revocation wins a concurrent patch', async () => {
    const { store, db } = await setup();
    const editor = 'g:editor';
    await shareWithEditor(store, 'sky', uid, editor);
    for (const member of [uid, editor]) await withBuiltShelf(store, member);
    const access = db.collection('gameAccess').doc('sky');
    await Promise.all([
      store.setSubmissionTitle(1, 'New'),
      db.runTransaction(async (tx) => {
        const current = (await tx.get(access)).data()!;
        tx.set(access, { ...current, editorUids: [], memberUids: [uid] });
      }),
    ]);
    for (const member of [uid, editor]) {
      expect(await store.getShelf(member)).toMatchObject({ stale: true, rounds: [] });
      await withBuiltShelf(store, member);
    }
    expect((await store.getShelf(uid))?.rounds[0]?.title).toBe('New');
    expect((await store.getShelf(editor))?.rounds).toEqual([]);
  });

  it('falls back to a tombstone for a transform it cannot mirror', async () => {
    const { db, store, ref } = await setup();
    const tally = beginReadTally();
    await db.runTransaction(async (tx) => {
      await tx.get(ref);
      tx.update(ref, { title: FieldValue.serverTimestamp() });
    });
    expect(tally.notes?.shelfPatchFallback).toBe('unsupported');
    expect(await store.getShelf(uid)).toMatchObject({ rounds: [], stale: true });
  });

  it('retains the oversize reason across later writes to a stale shelf', async () => {
    const { store } = await setup();
    const tally = beginReadTally();
    await store.setSubmissionTitle(1, 'a'.repeat(900_000));
    expect(await store.getShelf(uid)).toMatchObject({ rounds: [], stale: true });
    await store.setSubmissionNotifiedStatus(1, 'building');
    expect(tally.notes?.shelfPatchFallback).toBe('oversize');
  });

  it('commits a tombstone when staging the patched document fails', async () => {
    const { store, fake } = await setup();
    const run = fake.db.runTransaction.bind(fake.db);
    vi.spyOn(fake.db, 'runTransaction').mockImplementationOnce((callback) =>
      run(async (tx) => {
        vi.spyOn(tx, 'set').mockImplementationOnce(() => {
          throw new Error('invalid shelf');
        });
        return callback(tx);
      }),
    );
    const tally = beginReadTally();
    await store.setDraftShared(1, at);
    expect(tally.notes?.shelfPatchFallback).toBe('write_error');
    expect((await store.getSubmission(1))?.draftSharedAt).toBe(at);
    expect(await store.getShelf(uid)).toMatchObject({ rounds: [], stale: true });
  });

  it('commits a tombstone if the shelf read fails', async () => {
    const { store, fake } = await setup();
    const run = fake.db.runTransaction.bind(fake.db);
    vi.spyOn(fake.db, 'runTransaction').mockImplementationOnce((callback) =>
      run(async (tx) => {
        const get = tx.get.bind(tx);
        vi.spyOn(tx, 'get').mockImplementation((ref) => {
          if ('path' in ref && ref.path === `shelves/${uid}`) throw new Error('read failed');
          return get(ref);
        });
        return callback(tx);
      }),
    );
    const tally = beginReadTally();
    await store.setSubmissionTitle(1, 'Updated');
    expect(tally.notes?.shelfPatchFallback).toBe('patch_error');
    expect((await store.getSubmission(1))?.title).toBe('Updated');
    expect(await store.getShelf(uid)).toMatchObject({ rounds: [], stale: true });
  });
});
