import { describe, expect, it, vi } from 'vitest';
import type { VersionManifest } from './games-store.js';
import { createGateCrashProbe, type GateCrashProbeDeps } from './gate-crash.js';
import { DELIVERY_GATE_NEVER_STARTED_MSG, GATE_NOT_STARTED_REF } from './gate-never-started.js';
import type { SubmissionRecord } from '../platform/store.js';

const DELIVERED_AT = '2026-12-06T13:09:46.000Z';
const PREVIEW_AT = '2026-12-06T13:11:20.000Z';
const NOW = Date.parse('2026-12-06T13:40:00.000Z');

// Publish v1 never gated, then a green preview v2.
function record(overrides: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    jobId: 1000391,
    ownerUid: 'u:creator',
    title: 'Neon',
    createdAt: DELIVERED_AT,
    slug: 'neon',
    state: 'submitted',
    stateSince: DELIVERED_AT,
    roundGeneration: 3,
    deliveredVersion: 'v1',
    previewVersion: 'v2',
    costs: [{ kind: 'gate_run', at: PREVIEW_AT, by: 'cloud-build', ref: 'build-preview', version: 'v2' }],
    ...overrides,
  } as SubmissionRecord;
}

function deps(manifests: Record<string, Partial<VersionManifest>>, overrides: Partial<GateCrashProbeDeps> = {}) {
  const d: GateCrashProbeDeps = {
    recordJobTransition: vi.fn(async () => true),
    recordJobCost: vi.fn(async () => {}),
    getManifest: vi.fn(async (_slug: string, version: string) => manifests[version] ?? null),
    putGateCrash: vi.fn(async () => true),
    claimGateAutoRetry: vi.fn(async () => true),
    retryGate: vi.fn(async () => ({ buildId: 'build-restart' })),
    readBuildOutcome: vi.fn(async () => 'unknown' as const),
    log: { info: vi.fn(), warn: vi.fn() },
    now: () => NOW,
    thresholdMs: 10 * 60 * 1000,
    ...overrides,
  };
  return d;
}

const v1 = { createdAt: DELIVERED_AT, roundGeneration: 3, jobId: 1000391, deliveryMode: 'publish' as const };
const v2 = {
  createdAt: PREVIEW_AT,
  roundGeneration: 3,
  jobId: 1000391,
  deliveryMode: 'preview' as const,
  previewGate: { green: true, ranAt: PREVIEW_AT } as VersionManifest['previewGate'],
};

describe('a publish delivery whose gate never started', () => {
  it('restarts the publish gate once even though a newer preview passed', async () => {
    const d = deps({ v1, v2 });
    expect(await createGateCrashProbe(d)(record())).toBeNull();
    expect(d.claimGateAutoRetry).toHaveBeenCalledWith('neon', 'v1', GATE_NOT_STARTED_REF);
    expect(d.retryGate).toHaveBeenCalledWith({ jobId: 1000391, slug: 'neon', version: 'v1' });
    expect(d.recordJobCost).toHaveBeenCalledWith(
      1000391,
      expect.objectContaining({ kind: 'gate_run', ref: 'build-restart', version: 'v1' }),
    );
    expect(d.log.info).toHaveBeenCalledWith(expect.anything(), DELIVERY_GATE_NEVER_STARTED_MSG);
  });

  it('leaves a delivery alone while its gate run is recorded', async () => {
    const d = deps({ v1, v2 });
    const costs = [{ kind: 'gate_run' as const, at: DELIVERED_AT, by: 'cloud-build', ref: 'build-1', version: 'v1' }];
    await createGateCrashProbe(d)(record({ costs }));
    expect(d.retryGate).not.toHaveBeenCalled();
  });

  it('waits out the threshold', async () => {
    const d = deps({ v1, v2 }, { now: () => Date.parse(DELIVERED_AT) + 60_000 });
    await createGateCrashProbe(d)(record());
    expect(d.retryGate).not.toHaveBeenCalled();
  });

  it('does not restart twice once the claim is spent', async () => {
    const d = deps({ v1: { ...v1, gateAutoRetried: { failedBuildId: GATE_NOT_STARTED_REF, at: DELIVERED_AT } }, v2 });
    await createGateCrashProbe(d)(record());
    expect(d.claimGateAutoRetry).not.toHaveBeenCalled();
  });
});
