import { FieldValue } from '@google-cloud/firestore';
import type { ProposalRecord } from './records/contribution.js';
import type { GuardedFirestore } from './shelf-guard-firestore.js';
import type { InMemoryContributionStore } from './slices/contribution.js';

// The person's own proposals go; decisions on others' stay, unlinked.

// A null owner routes to the platform, as an erased game does.
function unlinkReviewer(record: ProposalRecord, uid: string): ProposalRecord {
  return {
    ...record,
    targetOwnerUid: record.targetOwnerUid === uid ? null : record.targetOwnerUid,
    ...(record.decision?.byUid === uid ? { decision: { ...record.decision, byUid: null } } : {}),
  };
}

export function eraseContributionsInMemory(store: InMemoryContributionStore, uid: string, at: string): void {
  for (const [id, suggestion] of [...store.suggestions]) {
    if (suggestion.ownerUid === uid) store.suggestions.set(id, { ...suggestion, ownerUid: null, updatedAt: at });
  }
  for (const [id, proposal] of [...store.proposals]) {
    if (proposal.proposerUid === uid) store.proposals.delete(id);
    else store.proposals.set(id, unlinkReviewer(proposal, uid));
  }
  store.contributorBlocks.delete(uid);
  for (const blocked of store.contributorBlocks.values()) blocked.delete(uid);
  for (const [slug, settings] of [...store.contributionSettings]) {
    if (settings.updatedByUid === uid) store.contributionSettings.set(slug, { ...settings, updatedByUid: undefined });
  }
}

export async function eraseContributions(db: GuardedFirestore, uid: string, at: string): Promise<void> {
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
  const writes: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
  for (const ref of deletes.values()) writes.push((batch) => batch.delete(ref));
  for (const doc of suggestions.docs) {
    writes.push((batch) => batch.set(doc.ref, { ownerUid: null, updatedAt: at }, { merge: true }));
  }
  // Field merges, so a decision landing meanwhile is kept.
  for (const doc of targeted.docs) {
    if (!deletes.has(doc.ref.path))
      writes.push((batch) => batch.set(doc.ref, { targetOwnerUid: null }, { merge: true }));
  }
  for (const doc of decided.docs) {
    if (!deletes.has(doc.ref.path)) {
      writes.push((batch) => batch.set(doc.ref, { decision: { byUid: null } }, { merge: true }));
    }
  }
  for (const doc of settings.docs) {
    writes.push((batch) =>
      batch.set(doc.ref, { contributions: { updatedByUid: FieldValue.delete() } }, { merge: true }),
    );
  }

  // Stay under Firestore's 500-op batch cap.
  const BATCH_SIZE = 450;
  for (let start = 0; start < writes.length; start += BATCH_SIZE) {
    const batch = db.batch();
    for (const write of writes.slice(start, start + BATCH_SIZE)) write(batch);
    await batch.commit();
  }
}
