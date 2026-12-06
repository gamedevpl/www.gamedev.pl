import { describe, expect, it, vi } from 'vitest';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';
import { createJobReconciler } from './job-reconciler.js';

const AT = '2026-12-06T13:09:46.000Z';

// Publish v1, then preview v2; `submitted` waits on v1's verdict.
async function setup(v1Gate: { green: boolean } | null) {
  const store = new InMemoryStore();
  await store.createSubmission(7, 'g:owner', 'Neon');
  await store.setSubmissionSlug(7, 'neon');
  await store.recordJobTransition(7, { to: 'building', at: AT, by: 'agent', reason: 'channel_signal' });
  await store.setSubmissionDeliveredVersion(7, 'v1');
  await store.recordJobTransition(7, { to: 'submitted', at: AT, by: 'agent', reason: 'sources_delivered' });
  await store.setSubmissionPreviewVersion(7, 'v2');
  const generation = (await store.getSubmission(7))!.roundGeneration ?? 1;
  const manifests: Record<string, object> = {
    v1: { roundGeneration: generation, ...(v1Gate ? { gate: { ...v1Gate, ranAt: AT, status: 'passed' } } : {}) },
    v2: { roundGeneration: generation, previewGate: { green: true, ranAt: AT } },
  };
  const gamesStore = {
    getManifest: vi.fn(async (_slug: string, version: string) => manifests[version] ?? null),
  } as unknown as GamesStore;
  const probeGateCrash = vi.fn(async () => null);
  const reconciler = createJobReconciler({
    store,
    gamesStore,
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    now: () => Date.parse(AT) + 10 * 60_000,
    observeQuietMs: 0,
    maxDeliveryNudges: 1,
    backendForRecord: async () => undefined,
    releaseWorkspace: async () => {},
    resumeBuild: vi.fn(async () => ({})),
    acknowledgeBuilderHandoff: vi.fn(async () => ({ started: false })),
    probeGateCrash,
    postGateScreenshot: async () => null,
    onGateRed: async () => false,
  });
  return { store, reconciler, probeGateCrash };
}

describe('a publish verdict behind a newer preview', () => {
  it('moves the job out of submitted', async () => {
    const { store, reconciler } = await setup({ green: true });
    const transition = await reconciler.reconcileGateVerdict((await store.getSubmission(7))!);
    expect(transition).toMatchObject({ to: 'ready_for_review', reason: 'gate_green' });
  });

  it('still probes when the publish gate has no verdict yet', async () => {
    const { store, reconciler, probeGateCrash } = await setup(null);
    expect(await reconciler.reconcileGateVerdict((await store.getSubmission(7))!)).toBeNull();
    expect((await store.getSubmission(7))!.state).toBe('submitted');
    expect(probeGateCrash).toHaveBeenCalledOnce();
  });
});
