// Decides what each held round payment became once its round is over.

import { isActiveBuildRound, resolveJobState, transitionClosesRound } from '../creation/job-state.js';
import { MAX_JOB_TRANSITIONS } from '../store/records/dispatch.js';
import type { PointsHold } from '../store/records/points.js';
import type { Store, SubmissionRecord } from './store.js';

// Long enough for any dispatch that is still on its way.
const UNDISPATCHED_GRACE_MS = 60 * 60_000;

// Failures of ours; running out of budget or stopping is not one.
const OUR_FAULT = new Set(['task_failed', 'task_timed_out', 'session_crashed']);

// What a hold became, or null while its round may still run.
export function holdOutcome(
  hold: PointsHold,
  record: SubmissionRecord | null,
  nowMs: number,
): 'spent' | 'released' | null {
  if (!record || !hold.round) return 'released';
  const heldAt = Date.parse(hold.at);
  const all = record.transitions ?? [];
  const since = all.filter((transition) => Date.parse(transition.at) >= heldAt);
  // A full history may have lost its start.
  const worked =
    since.some(({ to }) => to === 'dispatched' || to === 'building' || to === 'submitted') ||
    (all.length >= MAX_JOB_TRANSITIONS && since.length === all.length);
  const delivered = since.some(({ to }) => to === 'submitted' || to === 'ready_for_review');
  const current = (record.roundGeneration ?? 1) <= hold.round.generation && !record.abandonedAt;
  if (current) {
    // A crash leaves the round open; the next message holds again.
    if (since.at(-1)?.reason === 'session_crashed') return delivered ? null : 'released';
    const active = isActiveBuildRound({ state: resolveJobState(record), transitions: all });
    return worked || active || nowMs - heldAt < UNDISPATCHED_GRACE_MS ? null : 'released';
  }
  if (!worked) return 'released';
  const closing = since.find(transitionClosesRound);
  return closing && !delivered && OUR_FAULT.has(closing.reason ?? '') ? 'released' : 'spent';
}

// Runs whatever the mode, so switching points off strands nobody's hold.
export async function settleEndedRounds(
  store: Store,
  now: () => number,
  log: { error: (context: object, message: string) => void },
): Promise<void> {
  try {
    for (const hold of await store.points.openHolds()) {
      if (!hold.round) continue;
      const outcome = holdOutcome(hold, await store.getSubmission(hold.round.jobId), now());
      if (outcome) await store.points.settle(hold.id, outcome, new Date(now()).toISOString());
    }
  } catch (error) {
    log.error({ err: error }, 'could not settle points of ended rounds');
  }
}
