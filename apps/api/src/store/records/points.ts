export interface PointsAccount {
  uid: string;
  // Below zero after a store refund of points already used.
  available: number;
  held: number;
  updatedAt: string;
}

// Keyed by the store's transaction, so one purchase credits once.
export interface PointsPurchase {
  id: string;
  // Null once the account is erased; the row still blocks a replay.
  uid: string | null;
  points: number;
  at: string;
  refundedAt?: string;
}

export type PointsHoldState = 'held' | 'spent' | 'released';

// Keyed by what it pays for, so retries never pay twice.
export interface PointsHold {
  id: string;
  uid: string;
  points: number;
  state: PointsHoldState;
  at: string;
  // The build round it pays for, which decides how it settles.
  round?: { jobId: number; generation: number };
  settledAt?: string;
}

export type RoundAction = 'newGame' | 'change';
export type RoundPrices = Record<RoundAction, number>;

// Whether platform rounds cost points, and how many each kind costs.
export interface RoundPointsLimits {
  roundPointsMode?: 'on' | 'off';
  roundPointsPrices?: RoundPrices;
}

export type PointsBalance = Pick<PointsAccount, 'available' | 'held'>;

export type CreditResult = 'credited' | 'duplicate' | 'refused';

export type HoldResult =
  | { ok: true; fresh: boolean; balance: PointsBalance }
  | { ok: false; reason: 'insufficient' | 'settled'; balance: PointsBalance };

export function assertPoints(points: number): void {
  if (!Number.isSafeInteger(points) || points <= 0) throw new RangeError('points must be a positive whole number');
}

export function balanceOf(account: PointsAccount | undefined): PointsBalance {
  return { available: account?.available ?? 0, held: account?.held ?? 0 };
}

export function movedAccount(
  account: PointsAccount | undefined,
  uid: string,
  change: PointsBalance,
  at: string,
): PointsAccount {
  const from = balanceOf(account);
  return { uid, available: from.available + change.available, held: from.held + change.held, updatedAt: at };
}
