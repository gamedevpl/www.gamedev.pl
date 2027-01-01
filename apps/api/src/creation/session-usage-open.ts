import type { SubmissionRecord } from '../platform/store.js';

// Outlasts the hourly sweep, so unwatched jobs get one more read.
export const USAGE_SETTLE_MS = 2 * 60 * 60 * 1000;

// A session keeps billing after it delivers; usage is final once idle.
export function sessionUsageOpen(record: SubmissionRecord, ref: string, now: number): boolean {
  // Observing an undelivered idle session may nudge it into new spending.
  if (!record.roundDeliveryCount) return false;
  const entry = record.costs?.find((cost) => cost.kind === 'agent_session' && cost.ref === ref);
  if (!entry?.tokens || entry.finishedAt) return false;
  if (record.agentStateRef === ref && record.agentState === 'idle') return false;
  const since = Date.parse(record.stateSince ?? record.createdAt);
  return Number.isFinite(since) && now - since < USAGE_SETTLE_MS;
}
