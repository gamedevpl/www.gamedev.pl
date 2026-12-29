import { describe, expect, it } from 'vitest';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { eraseContributions } from './erase-contributions.js';
import { fakeFirestore } from './fake-firestore.js';
import type { ProposalRecord } from './records/contribution.js';

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';
// After any account a test creates.
const ERASED = '2999-01-01T00:00:00.000Z';
const LEAVER = 'g:leaver';

function proposal(id: string, patch: Partial<ProposalRecord>): ProposalRecord {
  return {
    id,
    targetSlug: 'sky',
    targetOwnerUid: 'g:ada',
    proposerUid: 'g:grace',
    base: { kind: 'store', version: 'v1' },
    kind: 'text',
    state: 'in_review',
    stateSince: T0,
    transitions: [],
    title: 'Faster clouds',
    description: 'Make the clouds move faster.',
    thread: [],
    createdAt: T0,
    updatedAt: T0,
    ...patch,
  };
}

const stores: Array<[string, () => Store]> = [
  ['InMemoryStore', () => new InMemoryStore()],
  ['FirestoreStore', () => new FirestoreStore(fakeFirestore().db)],
];

describe.each(stores)('account erasure of contributions in %s', (_name, create) => {
  it('deletes the proposals the person sent, in any state, and nobody else’s', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.putProposal(proposal('open', { proposerUid: LEAVER }));
    await store.putProposal(proposal('merged', { proposerUid: LEAVER, state: 'merged' }));
    await store.putProposal(proposal('other', {}));

    await store.deleteAccountIdentity(LEAVER, T1);

    expect((await store.listProposals()).map((record) => record.id)).toEqual(['other']);
    expect(await store.getProposal('other')).toEqual(proposal('other', {}));
  });

  it('unlinks the person from proposals they received or decided', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    const decision = { at: T0, byUid: LEAVER, reviewer: 'creator' as const, note: 'No thanks' };
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER }));
    await store.putProposal(proposal('decided', { state: 'declined', decision }));

    await store.deleteAccountIdentity(LEAVER, T1);

    expect(await store.getProposal('received')).toEqual(proposal('received', { targetOwnerUid: null }));
    expect(await store.getProposal('decided')).toEqual(
      proposal('decided', { state: 'declined', decision: { ...decision, byUid: null } }),
    );
  });

  it('hands a received proposal to whoever owns the game now', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.ensureGameAccess('sky', 'g:ada', T0, T0);
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER }));

    await store.deleteAccountIdentity(LEAVER, T1);

    expect((await store.getProposal('received'))?.targetOwnerUid).toBe('g:ada');
  });

  it('still reroutes a proposal written between the fence and the sweep', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.ensureGameAccess('sky', 'g:ada', T0, T0);
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER }));

    await store.beginAccountErasure(LEAVER, ERASED);
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER, state: 'expired' }));
    await store.deleteAccountIdentity(LEAVER, ERASED);

    expect(await store.getProposal('received')).toMatchObject({ state: 'expired', targetOwnerUid: 'g:ada' });
  });

  it('does not hand a proposal to an owner erased a moment earlier', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.upsertUser({ uid: 'g:ada' });
    await store.ensureGameAccess('sky', 'g:ada', T0, T0);
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER }));
    const readAccess = store.getGameAccess.bind(store);
    let seen = false;
    store.getGameAccess = async (slug) => {
      const access = await readAccess(slug);
      if (!seen) {
        seen = true;
        await store.deleteAccountIdentity('g:ada', ERASED);
      }
      return access;
    };

    await store.deleteAccountIdentity(LEAVER, ERASED);

    expect(seen).toBe(true);
    expect((await store.getProposal('received'))?.targetOwnerUid).toBeNull();
  });

  it('drops a late write of an erased person’s proposal', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.putProposal(proposal('open', { proposerUid: LEAVER }));
    const stale = (await store.getProposal('open'))!;

    await store.deleteAccountIdentity(LEAVER, ERASED);
    await store.putProposal(stale);

    expect(await store.getProposal('open')).toBeNull();
  });

  it('keeps a late write about others but not the erased reviewer in it', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.ensureGameAccess('sky', 'g:ada', T0, T0);
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER }));
    const stale = (await store.getProposal('received'))!;
    stale.decision = { at: T0, byUid: LEAVER, reviewer: 'creator' };

    await store.deleteAccountIdentity(LEAVER, ERASED);
    await store.putProposal({ ...stale, state: 'expired' });

    const after = await store.getProposal('received');
    expect(after).toMatchObject({ state: 'expired', targetOwnerUid: 'g:ada', decision: { byUid: null } });
  });

  it('lets someone who signed up again send proposals', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.deleteAccountIdentity(LEAVER, T1);
    await store.upsertUser({ uid: LEAVER });

    await store.putProposal(proposal('fresh', { proposerUid: LEAVER }));

    expect(await store.getProposal('fresh')).not.toBeNull();
  });

  it('deletes blocks in both directions and keeps unrelated ones', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.blockContributor({ ownerUid: LEAVER, blockedUid: 'g:grace', createdAt: T0 });
    await store.blockContributor({ ownerUid: 'g:ada', blockedUid: LEAVER, createdAt: T0 });
    await store.blockContributor({ ownerUid: 'g:ada', blockedUid: 'g:grace', createdAt: T0 });

    await store.deleteAccountIdentity(LEAVER, T1);

    expect(await store.listContributorBlocks(LEAVER)).toEqual([]);
    expect((await store.listContributorBlocks('g:ada')).map((row) => row.blockedUid)).toEqual(['g:grace']);
  });

  it('keeps a game’s proposal setting but not who changed it', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.putContributionSettings({ slug: 'sky', mode: 'review', updatedAt: T0, updatedByUid: LEAVER });

    await store.deleteAccountIdentity(LEAVER, T1);

    const settings = await store.getContributionSettings('sky');
    expect(settings).toMatchObject({ mode: 'review', updatedAt: T0 });
    expect(settings?.updatedByUid).toBeUndefined();
  });

  it('is safe to run twice', async () => {
    const store = create();
    await store.upsertUser({ uid: LEAVER });
    await store.putProposal(proposal('open', { proposerUid: LEAVER }));

    await store.deleteAccountIdentity(LEAVER, T1);
    await store.deleteAccountIdentity(LEAVER, T1);

    expect(await store.listProposals()).toEqual([]);
  });
});

describe('eraseContributions in Firestore', () => {
  it('leaves a proposal deleted when its author is erased at the same time', async () => {
    const { db } = fakeFirestore();
    const store = new FirestoreStore(db);
    const decision = { at: T0, byUid: LEAVER, reviewer: 'creator' as const };
    await store.putProposal(proposal('received', { targetOwnerUid: LEAVER, decision }));
    // Runs after the queries, before the writes.
    const lookup = {
      getGameAccess: async () => {
        await db.collection('proposals').doc('received').delete();
        return null;
      },
      listSubmissionsBySlug: async () => [],
    };

    await eraseContributions(db as never, LEAVER, T1, lookup);

    expect(await store.listProposals()).toEqual([]);
    expect(await store.getProposal('received')).toBeNull();
  });
});
