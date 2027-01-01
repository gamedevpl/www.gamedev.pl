import type { RoundAction, RoundPointsLimits, RoundPrices } from '../records/points.js';
import type { CreationLimits } from '../records/quota.js';

export const DEFAULT_ROUND_PRICES: RoundPrices = { newGame: 3, change: 1 };

// A price that is not a positive whole number falls back.
function price(action: RoundAction, ...candidates: unknown[]): number {
  const valid = candidates.find((value) => Number.isSafeInteger(value) && (value as number) > 0);
  return (valid as number | undefined) ?? DEFAULT_ROUND_PRICES[action];
}

// A patch over stored round points; absent fields keep their value.
export function mergeRoundPoints(
  patch: Partial<CreationLimits>,
  stored: Partial<CreationLimits> | null | undefined,
): Required<RoundPointsLimits> {
  const [asked, kept] = [patch.roundPointsPrices, stored?.roundPointsPrices];
  return {
    roundPointsMode: (patch.roundPointsMode ?? stored?.roundPointsMode) === 'on' ? 'on' : 'off',
    roundPointsPrices: {
      newGame: price('newGame', asked?.newGame, kept?.newGame),
      change: price('change', asked?.change, kept?.change),
    },
  };
}

export const readRoundPoints = (data: Partial<CreationLimits> | undefined): Required<RoundPointsLimits> =>
  mergeRoundPoints({}, data);
