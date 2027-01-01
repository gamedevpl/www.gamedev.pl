import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { createManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import { admitRound, withPoints } from './round-points.js';

const UID = 'g:creator';
const DAY = '2027-01-01';
const T0 = Date.parse(`${DAY}T10:00:00.000Z`);
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

async function setup(points: number, mode: 'on' | 'off' = 'on') {
  const store = new InMemoryStore();
  await store.setCreationLimits({ roundPointsMode: mode });
  if (points > 0) await store.points.credit({ id: 'tx-1', uid: UID, points, at: at(0) });
  const jobId = await store.allocateJobId();
  await store.createSubmission(jobId, UID, 'Game');
  const gate = withPoints(
    createManagedAvailabilityGate({
      store,
      now: () => T0,
      hasPlatformBackend: true,
      configuredVendors: new Set(['anthropic']),
      defaultVendor: 'anthropic',
      ttlMs: 0,
      peekTtlMs: 0,
    }),
    store,
    () => T0,
  );
  return { store, jobId, gate, round: { jobId, uid: UID, action: 'change' as const, now: () => T0 } };
}

describe('points gate', () => {
  it('asks nobody for points until the mode is on', async () => {
    const { store, gate, round } = await setup(0, 'off');
    expect(await admitRound(gate, round)).toEqual({ available: true });
    expect(await store.points.openHolds()).toEqual([]);
  });

  it('refuses a creator without points and spends no daily slot', async () => {
    const { store, gate, round } = await setup(0);
    expect(await gate.peek(UID, DAY)).toEqual({ available: false, reason: 'no_points' });
    expect(await admitRound(gate, round)).toEqual({ available: false, reason: 'no_points' });
    expect(await store.getGlobalManagedBuildCount(DAY)).toBe(0);
  });

  it('holds one price per round, however often the round is dispatched', async () => {
    const { store, gate, round } = await setup(4);
    await admitRound(gate, round);
    await admitRound(gate, round);
    expect(await store.points.balance(UID)).toEqual({ available: 3, held: 1 });
    await store.bumpRoundGeneration(round.jobId);
    await gate.points!.reserve({ ...round, action: 'newGame' });
    expect(await store.points.balance(UID)).toEqual({ available: 0, held: 4 });
  });

  it('releases only the hold this dispatch took', async () => {
    const { store, gate, round } = await setup(4);
    const first = await gate.points!.reserve(round);
    const nudge = await gate.points!.reserve(round);
    if (nudge.ok) await nudge.release();
    expect((await store.points.balance(UID)).held).toBe(1);
    if (first.ok) await first.release();
    expect(await store.points.balance(UID)).toEqual({ available: 4, held: 0 });
    expect(await gate.points!.reserve(round)).toMatchObject({ ok: true });
  });

  it('keeps prepaid rounds going under the budget brake, and free ones not', async () => {
    const { store, gate } = await setup(4);
    await store.setCreationLimits({ managedBuilderMode: 'off', managedSparesPaid: true });
    expect(await gate.peek(UID, DAY)).toEqual({ available: true });
    expect(await gate.checkAndSpend(UID, DAY, false)).toEqual({ available: false, reason: 'outage' });
  });

  it('names the outage, not the empty balance, when the builder is down', async () => {
    const { store, gate } = await setup(0);
    await store.setCreationLimits({ managedBuilderMode: 'off' });
    expect(await gate.peek(UID, DAY)).toEqual({ available: false, reason: 'outage' });
  });

  it('uses stored prices, and ignores a nonsense one', async () => {
    const { store, gate } = await setup(4);
    await store.setCreationLimits({ roundPointsPrices: { newGame: 5, change: 0 } });
    expect(await gate.points!.refusal(UID, DAY, 'newGame')).toEqual({ available: false, reason: 'no_points' });
    expect(await gate.points!.refusal(UID, DAY, 'change')).toBeNull();
  });
});
