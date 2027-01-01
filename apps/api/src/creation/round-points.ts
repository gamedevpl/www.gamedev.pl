// Points for platform rounds: reserved before the work, settled after it.

import type { ManagedAvailability, ManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import { BOT_UID_PREFIX, type Store } from '../platform/store.js';
import type { RoundAction } from '../store/records/points.js';
import { readRoundPoints } from '../store/slices/round-points-limits.js';

export type RoundReservation = { ok: true; release: () => Promise<void> } | { ok: false };

export interface RoundPoints {
  // Why a creator who pays with points cannot start, or null.
  refusal(uid: string, dateStr: string, action: RoundAction): Promise<Refusal | null>;
  // One hold per job and generation, so nudges and repairs are free.
  reserve(input: { jobId: number; uid: string; action: RoundAction }): Promise<RoundReservation>;
}

type Refusal = Extract<ManagedAvailability, { available: false }>;

export type PointsGate = ManagedAvailabilityGate & { points?: RoundPoints };

const UNPAID: RoundReservation = { ok: true, release: async () => {} };
const NO_POINTS: Refusal = { available: false, reason: 'no_points' };

export const roundHoldId = (jobId: number, generation: number) => `round:${jobId}:${generation}`;

// Wraps the availability gate, so every caller learns about points from it.
export function withPoints(
  inner: ManagedAvailabilityGate,
  store: Store | undefined,
  now: () => number = Date.now,
): PointsGate {
  if (!store) return inner;
  const limits = async () => readRoundPoints((await inner.limits?.()) ?? undefined);

  // Automation keeps its own allowance, so it never pays.
  const charges = async (uid: string) => !uid.startsWith(BOT_UID_PREFIX) && (await limits()).roundPointsMode === 'on';

  const points: RoundPoints = {
    async refusal(uid, dateStr, action) {
      if (!(await charges(uid))) return null;
      const price = (await limits()).roundPointsPrices[action];
      if ((await store.points.balance(uid)).available >= price) return null;
      // Never send someone to buy points for a builder that is down.
      const builder = await inner.peek(uid, dateStr, true);
      return builder.available ? NO_POINTS : builder;
    },
    async reserve({ jobId, uid, action }) {
      if (!(await charges(uid))) return UNPAID;
      const generation = await store.ensureRoundGeneration(jobId);
      if (generation === null) return { ok: false };
      const id = roundHoldId(jobId, generation);
      const at = new Date(now()).toISOString();
      const price = (await limits()).roundPointsPrices[action];
      const held = await store.points.hold({ id, uid, points: price, at, round: { jobId, generation } });
      if (!held.ok) return { ok: false };
      // An older hold already paid for a session, so it stands.
      if (!held.fresh) return UNPAID;
      return {
        ok: true,
        release: async () => void (await store.points.settle(id, 'released', new Date(now()).toISOString())),
      };
    },
  };

  // `paid: false` marks a round the platform funds, like operator retries.
  async function admit(call: 'peek' | 'checkAndSpend', uid: string, dateStr: string, paid?: boolean) {
    if (paid === false || !(await charges(uid))) return inner[call](uid, dateStr, false);
    return (await points.refusal(uid, dateStr, 'change')) ?? inner[call](uid, dateStr, true);
  }

  return {
    peek: (uid, dateStr, paid) => admit('peek', uid, dateStr, paid),
    checkAndSpend: (uid, dateStr, paid) => admit('checkAndSpend', uid, dateStr, paid),
    resolveVendor: () => inner.resolveVendor(),
    points,
  };
}

// Admits a round on a job that exists: daily slot, then points.
export async function admitRound(
  gate: PointsGate,
  input: { jobId: number; uid: string; action: RoundAction; now: () => number },
): Promise<ManagedAvailability> {
  const availability = await gate.checkAndSpend(input.uid, new Date(input.now()).toISOString().slice(0, 10));
  if (!availability.available || !gate.points) return availability;
  return (await gate.points.reserve(input)).ok ? availability : NO_POINTS;
}
