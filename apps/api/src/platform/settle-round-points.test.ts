import { describe, expect, it, vi } from 'vitest';
import type { JobTransition } from '../creation/job-state.js';
import type { PointsHold } from '../store/records/points.js';
import { holdOutcome, settleEndedRounds } from './settle-round-points.js';
import { InMemoryStore, type SubmissionRecord } from './store.js';

const UID = 'g:creator';
const T0 = Date.parse('2027-01-01T10:00:00.000Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

describe('holdOutcome', () => {
  const hold: PointsHold = {
    id: 'round:1:1',
    uid: UID,
    points: 1,
    state: 'held',
    at: at(0),
    round: { jobId: 1, generation: 1 },
  };
  const move = (to: JobTransition['to'], reason?: string, by: JobTransition['by'] = 'reconciler'): JobTransition => ({
    to,
    by,
    at: at(1),
    ...(reason ? { reason } : {}),
  });
  const record = (roundGeneration: number, ...transitions: JobTransition[]) =>
    ({ jobId: 1, roundGeneration, state: transitions.at(-1)?.to, transitions }) as SubmissionRecord;
  const outcome = (row: SubmissionRecord | null, minutes = 5) => holdOutcome(hold, row, T0 + minutes * 60_000);

  it.each([
    ['a running round waits', record(1, move('dispatched'), move('building')), null],
    ['a queued round waits', record(1, move('queued')), null],
    ['a delivered game is spent', record(2, move('dispatched'), move('submitted'), move('ready_for_review')), 'spent'],
    ['a reached budget is spent', record(2, move('dispatched'), move('canceled', 'budget_reached')), 'spent'],
    [
      'a creator stop is spent',
      record(2, move('building'), move('needs_changes', 'creator_stopped', 'creator')),
      'spent',
    ],
    [
      'an agent that made nothing is spent',
      record(2, move('building'), move('failed', 'task_completed_without_delivery')),
      'spent',
    ],
    ['a failed session is given back', record(2, move('dispatched'), move('failed', 'task_failed')), 'released'],
    [
      'a crashed session is given back',
      record(1, move('building'), move('needs_changes', 'session_crashed')),
      'released',
    ],
    [
      'a round never started is given back',
      record(2, move('queued'), move('failed', 'dispatch_reaper_exhausted')),
      'released',
    ],
    ['a missing job is given back', null, 'released'],
  ] as const)('%s', (_name, row, expected) => {
    expect(outcome(row)).toBe(expected);
  });

  it('gives back a round that stayed undispatched past the grace', () => {
    const idle = record(1);
    expect(outcome(idle, 5)).toBeNull();
    expect(outcome(idle, 120)).toBe('released');
  });
});

describe('settleEndedRounds', () => {
  it('settles what ended, with the mode off too', async () => {
    const store = new InMemoryStore();
    await store.points.credit({ id: 'tx-1', uid: UID, points: 4, at: at(0) });
    const jobId = await store.allocateJobId();
    await store.createSubmission(jobId, UID, 'Game');
    const generation = (await store.ensureRoundGeneration(jobId))!;
    await store.points.hold({ id: 'round', uid: UID, points: 1, at: at(0), round: { jobId, generation } });
    for (const [to, minute] of [
      ['queued', 1],
      ['dispatched', 2],
      ['failed', 3],
    ] as const)
      await store.recordJobTransition(jobId, { to, at: at(minute), by: 'reconciler', reason: 'task_failed' });
    const log = { error: vi.fn() };
    await settleEndedRounds(store, () => T0 + 10 * 60_000, log);
    expect(log.error).not.toHaveBeenCalled();
    expect(await store.points.balance(UID)).toEqual({ available: 4, held: 0 });
  });
});
