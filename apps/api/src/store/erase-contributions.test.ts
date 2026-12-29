import { describe, expect, it } from 'vitest';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { fakeFirestore } from './fake-firestore.js';
import type { ProposalRecord } from './records/contribution.js';

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-02T00:00:00.000Z';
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
