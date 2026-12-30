import { FieldValue } from '@google-cloud/firestore';
import { resolveGameAccess, type GameOwnerLookup } from '../platform/game-access-resolve.js';
import type { ProposalRecord } from './records/contribution.js';
import { proposalUids, withoutErased } from './records/proposal-erasure.js';
import type { GuardedFirestore } from './shelf-guard-firestore.js';
import type { InMemoryContributionStore } from './slices/contribution.js';
import { erasedInTransaction } from './slices/erasure-fence.js';

// The person's own proposals go; decisions on others' stay, unlinked.

// The game may have changed hands, so its owner is looked up.
async function ownersNow(lookup: GameOwnerLookup, uid: string, slugs: string[]): Promise<Map<string, string | null>> {
  const entries = [...new Set(slugs)].map(async (slug): Promise<[string, string | null]> => {
    const { owner } = await resolveGameAccess(lookup, slug);
    return [slug, owner.kind === 'creator' && owner.uid !== uid ? owner.uid : null];
  });
  return new Map(await Promise.all(entries));
}

function unlinkReviewer(record: ProposalRecord, uid: string, owners: Map<string, string | null>): ProposalRecord {
  const next = { ...record };
  if (next.targetOwnerUid === uid) next.targetOwnerUid = owners.get(next.targetSlug) ?? null;
  if (next.decision?.byUid === uid) next.decision = { ...next.decision, byUid: null };
  return next;
}

export async function eraseContributionsInMemory(
  store: InMemoryContributionStore,
  uid: string,
  at: string,
  lookup: GameOwnerLookup,
): Promise<void> {
  const received = [...store.proposals.values()].filter((proposal) => proposal.targetOwnerUid === uid);
  const owners = await ownersNow(
    lookup,
    uid,
    received.map((proposal) => proposal.targetSlug),
  );
  for (const [id, suggestion] of [...store.suggestions]) {
    if (suggestion.ownerUid === uid) store.suggestions.set(id, { ...suggestion, ownerUid: null, updatedAt: at });
  }
  for (const [id, proposal] of [...store.proposals]) {
    if (proposal.proposerUid === uid) {
      store.proposals.delete(id);
      continue;
    }
    const next = unlinkReviewer(proposal, uid, owners);
    const kept = withoutErased(next, undefined, new Set(proposalUids(next).filter(store.isErased)));
    if (kept) store.proposals.set(id, kept);
    else store.proposals.delete(id);
  }
  store.contributorBlocks.delete(uid);
  for (const blocked of store.contributorBlocks.values()) blocked.delete(uid);
  for (const [slug, settings] of [...store.contributionSettings]) {
    if (settings.updatedByUid === uid) store.contributionSettings.set(slug, { ...settings, updatedByUid: undefined });
  }
}

export async function eraseContributions(
  db: GuardedFirestore,
  uid: string,
  at: string,
  lookup: GameOwnerLookup,
): Promise<void> {
  const proposals = db.collection('proposals');
  const blocks = db.collection('contributorBlocks');
  // Every read first, so a failed query leaves nothing half-erased.
  const [suggestions, proposed, targeted, decided, blocksMade, blocksReceived, settings] = await Promise.all([
    db.collection('suggestions').where('ownerUid', '==', uid).get(),
    proposals.where('proposerUid', '==', uid).get(),
    proposals.where('targetOwnerUid', '==', uid).get(),
    proposals.where('decision.byUid', '==', uid).get(),
    blocks.where('ownerUid', '==', uid).get(),
    blocks.where('blockedUid', '==', uid).get(),
    db.collection('games').where('contributions.updatedByUid', '==', uid).get(),
  ]);

  const deletes = new Map(
    [...proposed.docs, ...blocksMade.docs, ...blocksReceived.docs].map((d) => [d.ref.path, d.ref]),
  );
  const received = targeted.docs.filter((doc) => !deletes.has(doc.ref.path));
  const slugOf = (doc: FirebaseFirestore.QueryDocumentSnapshot) => (doc.data() as ProposalRecord).targetSlug;
  const owners = await ownersNow(lookup, uid, received.map(slugOf));
  const writes: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
  for (const ref of deletes.values()) writes.push((batch) => batch.delete(ref));
  for (const doc of suggestions.docs) {
    writes.push((batch) => batch.set(doc.ref, { ownerUid: null, updatedAt: at }, { merge: true }));
  }
  for (const doc of settings.docs) {
    writes.push((batch) =>
      batch.set(doc.ref, { contributions: { updatedByUid: FieldValue.delete() } }, { merge: true }),
    );
  }

  // One transaction each: a proposal deleted meanwhile must stay deleted.
  const refs = new Map([...received, ...decided.docs].map((doc) => [doc.ref.path, doc.ref]));
  for (const ref of refs.values()) {
    if (deletes.has(ref.path)) continue;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const next = unlinkReviewer(snap.data() as ProposalRecord, uid, owners);
      // The owner found earlier may have been erased since.
      const uids = proposalUids(next);
      const flags = await Promise.all(uids.map((each) => erasedInTransaction(db, tx, each)));
      const kept = withoutErased(next, undefined, new Set(uids.filter((_, index) => flags[index])));
      if (kept) tx.set(ref, kept);
      else tx.delete(ref);
    });
  }

  // Stay under Firestore's 500-op batch cap.
  const BATCH_SIZE = 450;
  for (let start = 0; start < writes.length; start += BATCH_SIZE) {
    const batch = db.batch();
    for (const write of writes.slice(start, start + BATCH_SIZE)) write(batch);
    await batch.commit();
  }
}
