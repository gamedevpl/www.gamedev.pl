import type { CreationLimits } from '../records/quota.js';

type PaidSpares = Pick<CreationLimits, 'managedSparesPaid' | 'gateSparesPaid'>;
type Stored = Partial<CreationLimits> | null | undefined;

// Writing a lane without naming the exemption ends it.
function spares(touched: boolean, asked: boolean | undefined, closed: boolean, stored: boolean | undefined): boolean {
  if (!touched && asked === undefined) return stored === true;
  // A full stop stands: a milder alert must not reopen it.
  if (closed && stored !== true) return false;
  return asked === true;
}

export function mergePaidSpares(patch: Partial<CreationLimits>, stored: Stored): PaidSpares {
  return {
    managedSparesPaid: spares(
      patch.managedBuilderMode !== undefined,
      patch.managedSparesPaid,
      (stored?.managedBuilderMode ?? 'auto') !== 'auto',
      stored?.managedSparesPaid,
    ),
    gateSparesPaid: spares(
      patch.gatePaused !== undefined,
      patch.gateSparesPaid,
      stored?.gatePaused === true,
      stored?.gateSparesPaid,
    ),
  };
}

export function readPaidSpares(data: Partial<CreationLimits> | undefined): PaidSpares {
  return { managedSparesPaid: data?.managedSparesPaid === true, gateSparesPaid: data?.gateSparesPaid === true };
}
