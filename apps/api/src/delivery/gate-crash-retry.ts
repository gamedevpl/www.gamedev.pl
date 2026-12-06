import type { DeliveryMode } from '@gamedevpl/contract';
import type { Store, SubmissionRecord } from '../platform/store.js';
import type { VersionManifest } from './games-store.js';
import type { GateBuildOutcome } from './gate-build-outcome.js';

export const DELIVERY_GATE_AUTO_RETRIED_MSG = 'delivery gate auto-retried';

export type GateAutoRetryTrigger = (input: {
  jobId: number;
  slug: string;
  version: string;
  mode?: 'health' | 'preview' | 'proposal';
}) => Promise<{ buildId?: string; accepted?: boolean } | void> | void;

export interface GateAutoRetryInput {
  jobId: number;
  roundGeneration: number;
  slug: string;
  version: string;
  failedBuildId: string;
  deliveryMode?: DeliveryMode;
  claimGateAutoRetry: (slug: string, version: string, failedBuildId: string) => Promise<boolean>;
  retryGate: GateAutoRetryTrigger;
  recordJobCost?: Store['recordJobCost'];
  log: {
    info: (context: object, message: string) => void;
    warn?: (context: object, message: string) => void;
  };
  now: () => number;
}

export type GateAutoRetryResult = 'retried' | 'already_claimed' | 'unavailable';

// Latest retry timestamp supersedes createdAt so old crashed builds are ignored.
export function candidateSince(
  manifest: Partial<Pick<VersionManifest, 'createdAt' | 'gateAutoRetried' | 'gateRetriedAt'>>,
  fallback: string,
): string {
  const retryTimes = [manifest.gateRetriedAt, manifest.gateAutoRetried?.at].filter(
    (value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)),
  );
  if (retryTimes.length > 0) {
    return retryTimes.sort((a, b) => Date.parse(b) - Date.parse(a))[0]!;
  }
  return manifest.createdAt ?? fallback;
}

export function triggerModeForDelivery(mode: DeliveryMode | undefined): 'preview' | 'proposal' | undefined {
  if (mode === 'preview' || mode === 'proposal') return mode;
  return undefined;
}

export async function tryAutoRetryGate(input: GateAutoRetryInput): Promise<GateAutoRetryResult> {
  const claimed = await input.claimGateAutoRetry(input.slug, input.version, input.failedBuildId);
  if (!claimed) return 'already_claimed';

  const mode = triggerModeForDelivery(input.deliveryMode);
  let gate: { buildId?: string; accepted?: boolean } | void;
  try {
    gate = await input.retryGate({
      jobId: input.jobId,
      slug: input.slug,
      version: input.version,
      ...(mode ? { mode } : {}),
    });
  } catch (error) {
    input.log.warn?.(
      { err: error, jobId: input.jobId, slug: input.slug, version: input.version, failedBuildId: input.failedBuildId },
      'delivery gate auto-retry trigger failed',
    );
    return 'unavailable';
  }

  const buildId = gate && typeof gate === 'object' && typeof gate.buildId === 'string' ? gate.buildId : undefined;
  const accepted = Boolean(buildId || (gate && typeof gate === 'object' && gate.accepted === true));
  if (!accepted) return 'unavailable';

  if (buildId && input.recordJobCost) {
    await input
      .recordJobCost(input.jobId, {
        kind: 'gate_run',
        at: new Date(input.now()).toISOString(),
        by: 'cloud-build',
        ref: buildId,
        version: input.version,
      })
      .catch((error: unknown) => {
        input.log.warn?.({ err: error, jobId: input.jobId, buildId }, 'could not record auto-retry gate cost');
      });
  }

  input.log.info(
    {
      delivery: {
        jobId: input.jobId,
        roundGeneration: input.roundGeneration,
        slug: input.slug,
        version: input.version,
        failedBuildId: input.failedBuildId,
        ...(buildId ? { retryBuildId: buildId } : {}),
      },
    },
    DELIVERY_GATE_AUTO_RETRIED_MSG,
  );
  return 'retried';
}

export async function maybeAutoRetryCrashedGate(input: {
  outcome: GateBuildOutcome;
  alreadyCrashed: boolean;
  record: SubmissionRecord;
  roundGeneration: number;
  version: string;
  buildId: string;
  manifest: Partial<VersionManifest>;
  claimGateAutoRetry?: (slug: string, version: string, failedBuildId: string) => Promise<boolean>;
  retryGate?: GateAutoRetryTrigger;
  recordJobCost?: Store['recordJobCost'];
  log: GateAutoRetryInput['log'];
  now: () => number;
}): Promise<boolean> {
  if (
    input.outcome !== 'failed' ||
    input.alreadyCrashed ||
    input.manifest.gateCrash ||
    input.manifest.gateAutoRetried ||
    !input.record.slug ||
    !input.claimGateAutoRetry ||
    !input.retryGate
  ) {
    return false;
  }
  const result = await tryAutoRetryGate({
    jobId: input.record.jobId,
    roundGeneration: input.roundGeneration,
    slug: input.record.slug,
    version: input.version,
    failedBuildId: input.buildId,
    deliveryMode: input.manifest.deliveryMode,
    claimGateAutoRetry: input.claimGateAutoRetry,
    retryGate: input.retryGate,
    recordJobCost: input.recordJobCost,
    log: input.log,
    now: input.now,
  });
  return result !== 'unavailable';
}
