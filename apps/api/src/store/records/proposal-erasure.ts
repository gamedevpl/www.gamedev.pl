import type { ProposalRecord } from './contribution.js';

export function proposalUids(record: ProposalRecord): string[] {
  const uids = [record.proposerUid, record.targetOwnerUid, record.decision?.byUid];
  return [...new Set(uids.filter((uid): uid is string => typeof uid === 'string'))];
}

// What a write may keep after erasure; null drops it.

// A late writer holds the old owner, so the stored one wins.
export function withoutErased(
  record: ProposalRecord,
  stored: ProposalRecord | undefined,
  erased: ReadonlySet<string>,
): ProposalRecord | null {
  if (erased.has(record.proposerUid)) return null;
  const next = { ...record };
  if (record.targetOwnerUid !== null && erased.has(record.targetOwnerUid)) {
    const current = stored?.targetOwnerUid ?? null;
    next.targetOwnerUid = current !== null && erased.has(current) ? null : current;
  }
  if (record.decision?.byUid && erased.has(record.decision.byUid)) next.decision = { ...record.decision, byUid: null };
  return next;
}
