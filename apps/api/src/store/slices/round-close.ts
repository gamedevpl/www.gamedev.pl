import {
  isActiveBuildRound,
  nextRoundGeneration,
  resolveJobState,
  transitionClosesRound,
  type JobState,
} from '../../creation/job-state.js';
import type { JobTransition } from '../../creation/job-state.js';
import { fromStoredSubmission, type SubmissionRecord } from '../records/submission.js';
import type { RoundClosedReason } from '../records/rounds.js';
import { lastRoundActivityAt } from '../../platform/quiet-round.js';

// A transition is refused unless every field given still matches the record.
export interface TransitionGuard {
  // The round's newest activity stamp.
  state?: JobState;
  // The stored state an observer read; null when it had none.
  observedState?: JobState | null;
  undispatched?: boolean;
  activityAt?: number;
  roundGeneration?: number;
  // The latest dispatch ref, so a replacement round is never closed.
  dispatchRef?: string | null;
  deliveredVersion?: string;
  previewVersion?: string;
}

export function guardHolds(sub: SubmissionRecord, guard: TransitionGuard): boolean {
  if (
    guard.undispatched &&
    (sub.dispatch?.refs.length || sub.deliveredVersion || sub.previewVersion || sub.builderHandoff || sub.abandonedAt)
  )
    return false;
  if (guard.state !== undefined && (resolveJobState(sub) ?? 'queued') !== guard.state) return false;
  if (
    guard.observedState !== undefined &&
    (sub.abandonedAt || (fromStoredSubmission(sub).state ?? null) !== guard.observedState)
  )
    return false;
  if (guard.activityAt !== undefined && lastRoundActivityAt(sub) !== guard.activityAt) return false;
  if (guard.roundGeneration !== undefined && (sub.roundGeneration ?? 1) !== guard.roundGeneration) return false;
  if ('deliveredVersion' in guard && sub.deliveredVersion !== guard.deliveredVersion) return false;
  if ('previewVersion' in guard && sub.previewVersion !== guard.previewVersion) return false;
  return guard.dispatchRef === undefined || (sub.dispatch?.refs.at(-1) ?? null) === guard.dispatchRef;
}

// Only a live queued job without a session may be claimed.
export function awaitsDispatch(sub: SubmissionRecord): boolean {
  return sub.state === 'queued' && !sub.abandonedAt && !sub.dispatch?.refs?.length;
}

// Operators may re-record; a creator may close a still-open round.
export function sameStateMayMove(sub: SubmissionRecord, transition: JobTransition): boolean {
  if (transition.by === 'operator') return true;
  return transition.by === 'creator' && transitionClosesRound(transition) && isActiveBuildRound(sub);
}

// Records why `closed`'s generation ended, for its now-stale keys.
export function stampRoundClosed(
  next: SubmissionRecord,
  closed: Pick<SubmissionRecord, 'roundGeneration' | 'roundStartedAt' | 'createdAt'>,
  reason: RoundClosedReason,
  at: string,
  detail?: string,
): void {
  const startedAt = closed.roundStartedAt ?? closed.createdAt;
  next.roundClosed = {
    generation: closed.roundGeneration ?? 1,
    reason,
    at,
    ...(detail ? { detail } : {}),
    ...(startedAt ? { startedAt } : {}),
  };
}

export function roundClosedReasonFor(transition: JobTransition): RoundClosedReason {
  if (transition.by === 'creator') return 'creator_action';
  if (transition.by === 'operator') return 'operator';
  if (transition.to === 'ready_for_review') return transition.by === 'gate' ? 'gate_green' : 'session_finished';
  if (transition.to === 'abandoned') return 'abandoned';
  return transition.to === 'failed' ? 'session_failed' : 'session_finished';
}

// A transition closed `closed`'s round: clear, receipt and stamp the cause.
export function closeRoundRecord(next: SubmissionRecord, closed: SubmissionRecord, transition: JobTransition): void {
  clearRoundSignals(next);
  stampReceiptRound(next, closed);
  stampRoundClosed(next, closed, roundClosedReasonFor(transition), transition.at, transition.reason);
}

// Fields a closed round clears -- signals belong to the round that ended.
export function clearRoundSignals(next: SubmissionRecord): void {
  delete next.seed;
  delete next.seedStatus;
  delete next.lastAgentSignalAt;
  delete next.lastAgentPresence;
  delete next.agentEndedAt;
  delete next.agentEndedBy;
  delete next.roundKitEngineRef;
  delete next.roundTypecheckPreflightBypassErrors;
  delete next.roundLastGateMetricKey;
  delete next.receiptRound;
  delete next.gateHold;
}

// Remembers which round a state transition closed, and its delivery.
export function stampReceiptRound(next: SubmissionRecord, closed: SubmissionRecord): void {
  if (closed.roundGeneration === undefined) return;
  // A round that delivered owns its newest candidate, preview or publish.
  const delivered = (closed.roundDeliveryCount ?? 0) > 0;
  const version = (delivered ? closed.previewVersion : undefined) ?? closed.deliveredVersion;
  next.receiptRound = { generation: closed.roundGeneration, ...(version ? { version } : {}) };
}

export function takeoverRecord(
  sub: SubmissionRecord,
  authorized: boolean,
  generation: number,
  at: string,
): SubmissionRecord | null {
  const state = resolveJobState(sub) ?? 'queued';
  if (
    !authorized ||
    (sub.roundGeneration ?? 1) !== generation ||
    sub.abandonedAt ||
    (sub.builder ?? sub.defaultBuilder ?? 'platform') !== 'self' ||
    !isActiveBuildRound({ state, transitions: sub.transitions }) ||
    state === 'submitted' ||
    state === 'publishing' ||
    sub.builderHandoff ||
    sub.agentEndedAt ||
    !sub.dispatch?.refs?.length
  )
    return null;
  const next: SubmissionRecord = {
    ...sub,
    roundGeneration: nextRoundGeneration(sub.roundGeneration ?? 1),
    agentEndedAt: at,
    agentEndedBy: 'takeover',
  };
  stampRoundClosed(next, sub, 'builder_handoff', at);
  // A takeover revokes the agent; its old key must not keep reading.
  delete next.receiptRound;
  return next;
}
