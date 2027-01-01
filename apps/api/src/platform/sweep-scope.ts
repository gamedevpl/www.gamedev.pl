// Which submissions the notify sweep still has business looking at.

import { hasPendingGateRepair, isHandoffAwaitingAck, type SweepScopeRecord } from './gate-repair-sweep.js';
export type { SweepScopeRecord } from './gate-repair-sweep.js';

// `needs_changes` is what was last told, not what the job does.
export function isSweepActive(record: SweepScopeRecord): boolean {
  if (record.abandonedAt) return false;
  if (record.lastNotifiedStatus === 'published') return false;
  // The gate owes a verdict, so the sweep must reach it.
  if (record.state === 'submitted') return true;
  // A vanished agent never acks; the sweep must do it.
  if (isHandoffAwaitingAck(record.builderHandoff)) return true;
  if (hasPendingGateRepair(record)) return true;
  return record.lastNotifiedStatus !== 'needs_changes';
}

// Indexable superset of isSweepActive; a stale false would silently drop jobs.
export function isRoundOpen(record: SweepScopeRecord): boolean {
  if (record.abandonedAt) return false;
  // Both must agree it shipped: a revise tip reopens the round.
  const derived = record.lastStatus ?? record.lastNotifiedStatus;
  return !(record.lastNotifiedStatus === 'published' && derived === 'published');
}
