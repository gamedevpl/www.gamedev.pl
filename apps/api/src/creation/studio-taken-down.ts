import type { SubmissionRecord } from '../platform/store.js';

// One taken-down round takes the whole slug down.
export function takenDownFlag(tip: SubmissionRecord, records: readonly SubmissionRecord[]): { takenDown?: true } {
  const pulled =
    Boolean(tip.moderationBlockedAt) ||
    (Boolean(tip.slug) && records.some((record) => record.slug === tip.slug && record.moderationBlockedAt));
  return pulled ? { takenDown: true } : {};
}
