import type { JobState } from './job-state.js';

// Transition reason a creator stop writes; also the status failure reason.
export const CREATOR_STOP_REASON = 'creator_stopped';

// Why POST /api/submissions/:token/stop refused, as the 409 `error`.
export const ROUND_STOP_REFUSALS = [
  'no_running_round',
  'not_platform_round',
  'round_starting',
  'gate_pending',
  'publishing',
  'builder_handoff_in_progress',
  'round_changed',
] as const;
export type RoundStopRefusal = (typeof ROUND_STOP_REFUSALS)[number];

// A stopped round is never refunded: its change counts as used.
export type RoundStopBudget = 'used';

export interface RoundStopResponse {
  ok: true;
  stopped: true;
  state: JobState;
  builder: 'platform';
  roundBudget: RoundStopBudget;
  // The new generation; no round is open until the creator starts one.
  roundGeneration: number;
  stoppedAt: string;
  // Latest delivered or previewed version, kept as is.
  keptVersion?: string;
}

export interface RoundStopRefusalResponse {
  error: RoundStopRefusal;
  state?: JobState;
  builder?: 'platform' | 'self';
}
