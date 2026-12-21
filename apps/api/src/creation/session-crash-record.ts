import type { Store, SubmissionRecord } from '../platform/store.js';
import { endHeldSession } from '../platform/gate-hold.js';
import type { JobTransition } from './job-state.js';
import { sessionCrashTransition } from './session-crash.js';

export async function recordSessionCrash(
  store: Pick<Store, 'getSubmission' | 'recordJobTransition' | 'markAgentEnded'>,
  evaluated: SubmissionRecord,
  dispatchRef: string,
  now: () => number,
): Promise<JobTransition | null> {
  if (!sessionCrashTransition(evaluated.state, now)) return null;
  const fresh = await store.getSubmission(evaluated.jobId);
  if (!fresh) return null;
  const transition = sessionCrashTransition(fresh.state, now);
  if (!transition) return null;
  const sameSession =
    fresh.dispatch?.refs.at(-1) === dispatchRef && (fresh.roundGeneration ?? 1) === (evaluated.roundGeneration ?? 1);
  if (sameSession && (await endHeldSession(store, fresh))) return null;
  const recorded = await store.recordJobTransition(evaluated.jobId, transition, {
    state: fresh.state ?? 'queued',
    roundGeneration: evaluated.roundGeneration ?? 1,
    dispatchRef,
  });
  return recorded ? transition : null;
}
