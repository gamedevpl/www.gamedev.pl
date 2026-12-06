import type { SubmissionRecord } from '../platform/store.js';
import type { GateCrashProbeDeps } from './gate-crash.js';
import { buildRefsForCandidate } from './gate-build-identity.js';
import { candidateSince, tryAutoRetryGate } from './gate-crash-retry.js';

export const DELIVERY_GATE_NEVER_STARTED_MSG = 'delivery gate never started';
// Claim marker standing in for a build that never existed.
export const GATE_NOT_STARTED_REF = 'not_started';

// Publish delivery with no verdict, crash or recorded build: restart once.
export async function restartNeverStartedGate(
  deps: GateCrashProbeDeps,
  record: SubmissionRecord,
  roundGeneration: number,
): Promise<boolean> {
  const version = record.deliveredVersion;
  if (!version || !record.slug || !deps.retryGate || !deps.claimGateAutoRetry) return false;
  const manifest = await deps.getManifest(record.slug, version);
  if (!manifest || (manifest.roundGeneration ?? 1) !== roundGeneration) return false;
  if (manifest.jobId !== undefined && manifest.jobId !== record.jobId) return false;
  if (manifest.gate || manifest.previewGate || manifest.gateCrash || manifest.gateAutoRetried) return false;
  const since = candidateSince(manifest, record.stateSince ?? record.createdAt);
  if (!Number.isFinite(Date.parse(since)) || deps.now() - Date.parse(since) <= deps.thresholdMs) return false;
  if (buildRefsForCandidate(record.costs, since, version).length > 0) return false;
  deps.log.info(
    { delivery: { jobId: record.jobId, roundGeneration, slug: record.slug, version } },
    DELIVERY_GATE_NEVER_STARTED_MSG,
  );
  const result = await tryAutoRetryGate({
    jobId: record.jobId,
    roundGeneration,
    slug: record.slug,
    version,
    failedBuildId: GATE_NOT_STARTED_REF,
    deliveryMode: manifest.deliveryMode,
    claimGateAutoRetry: deps.claimGateAutoRetry,
    retryGate: deps.retryGate,
    recordJobCost: deps.recordJobCost,
    log: deps.log,
    now: deps.now,
  });
  return result === 'retried';
}
