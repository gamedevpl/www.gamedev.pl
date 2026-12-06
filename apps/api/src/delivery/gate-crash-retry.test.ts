import { describe, expect, it, vi } from 'vitest';
import { createGcsGamesStore, type VersionManifest } from './games-store.js';
import { createGateCrashProbe, DELIVERY_GATE_CRASHED_MSG, type GateCrashProbeDeps } from './gate-crash.js';
import { DELIVERY_GATE_AUTO_RETRIED_MSG } from './gate-crash-retry.js';
import type { SubmissionRecord } from '../platform/store.js';

const DELIVERED_AT = '2026-12-06T11:00:00.000Z';
const FIRST_PROBE_NOW = Date.parse('2026-12-06T11:15:00.000Z');
const SECOND_PROBE_NOW = Date.parse('2026-12-06T11:30:00.000Z');

function makeRecord(overrides: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    jobId: 1001,
    ownerUid: 'u:creator',
    title: 'Demo Game',
    createdAt: DELIVERED_AT,
    slug: 'demo-game',
    state: 'submitted',
    stateSince: DELIVERED_AT,
    roundGeneration: 20,
    deliveredVersion: 'v1',
    costs: [{ kind: 'gate_run', at: DELIVERED_AT, by: 'cloud-build', ref: 'build-1', version: 'v1' }],
    ...overrides,
  } as SubmissionRecord;
}

function makeDeps(overrides: Partial<GateCrashProbeDeps> = {}): GateCrashProbeDeps {
  return {
    recordJobTransition: vi.fn(async () => true),
    recordJobCost: vi.fn(async () => {}),
    getManifest: vi.fn(async () => ({
      createdAt: DELIVERED_AT,
      roundGeneration: 20,
      deliveryMode: 'publish' as const,
    })),
    putGateCrash: vi.fn(async () => true),
    claimGateAutoRetry: vi.fn(async () => true),
    retryGate: vi.fn(async () => ({ buildId: 'build-2' })),
    readBuildOutcome: vi.fn(async () => 'failed' as const),
    log: { info: vi.fn(), warn: vi.fn() },
    now: () => FIRST_PROBE_NOW,
    thresholdMs: 10 * 60 * 1000,
    ...overrides,
  };
}

describe('gate crash automatic single retry', () => {
  it('auto-retries a crashed gate once and keeps the job pending', async () => {
    const d = makeDeps();
    const transition = await createGateCrashProbe(d)(makeRecord());

    expect(transition).toBeNull();
    expect(d.claimGateAutoRetry).toHaveBeenCalledWith('demo-game', 'v1', 'build-1');
    expect(d.retryGate).toHaveBeenCalledWith({ jobId: 1001, slug: 'demo-game', version: 'v1' });
    expect(d.recordJobCost).toHaveBeenCalledWith(
      1001,
      expect.objectContaining({ kind: 'gate_run', ref: 'build-2', version: 'v1' }),
    );
    expect(d.putGateCrash).not.toHaveBeenCalled();
    expect(d.recordJobTransition).not.toHaveBeenCalled();
    expect(d.log.info).toHaveBeenCalledWith(expect.anything(), DELIVERY_GATE_AUTO_RETRIED_MSG);
  });

  it('preserves preview mode when auto-retrying a crashed preview gate', async () => {
    const d = makeDeps({
      getManifest: vi.fn(async () => ({
        createdAt: DELIVERED_AT,
        roundGeneration: 20,
        deliveryMode: 'preview' as const,
      })),
    });
    const record = makeRecord({ state: 'building', deliveredVersion: undefined, previewVersion: 'v1' });
    expect(await createGateCrashProbe(d)(record)).toBeNull();
    expect(d.retryGate).toHaveBeenCalledWith({
      jobId: 1001,
      slug: 'demo-game',
      version: 'v1',
      mode: 'preview',
    });
  });

  it('does not auto-retry timed_out builds', async () => {
    const d = makeDeps({ readBuildOutcome: vi.fn(async () => 'timed_out' as const) });
    const transition = await createGateCrashProbe(d)(makeRecord());

    expect(transition).toMatchObject({ to: 'needs_changes', reason: 'gate_crashed' });
    expect(d.claimGateAutoRetry).not.toHaveBeenCalled();
    expect(d.retryGate).not.toHaveBeenCalled();
    expect(d.putGateCrash).toHaveBeenCalledOnce();
  });

  it('does not mark crashed when a concurrent poll already claimed the auto-retry', async () => {
    const d = makeDeps({ claimGateAutoRetry: vi.fn(async () => false) });
    expect(await createGateCrashProbe(d)(makeRecord())).toBeNull();
    expect(d.retryGate).not.toHaveBeenCalled();
    expect(d.putGateCrash).not.toHaveBeenCalled();
  });

  it('falls back to gate_crashed when the auto-retry trigger is unavailable', async () => {
    const d = makeDeps({ retryGate: vi.fn(async () => ({})) });
    const transition = await createGateCrashProbe(d)(makeRecord());

    expect(transition).toMatchObject({ to: 'needs_changes', reason: 'gate_crashed' });
    expect(d.putGateCrash).toHaveBeenCalledWith('demo-game', 'v1', expect.objectContaining({ buildId: 'build-1' }));
    expect(d.log.info).toHaveBeenCalledWith(expect.anything(), DELIVERY_GATE_CRASHED_MSG);
  });

  it('marks gate_crashed if the auto-retried build also fails without looping', async () => {
    const retryAt = new Date(FIRST_PROBE_NOW).toISOString();
    const d = makeDeps({
      now: () => SECOND_PROBE_NOW,
      getManifest: vi.fn(async () => ({
        createdAt: DELIVERED_AT,
        roundGeneration: 20,
        deliveryMode: 'publish' as const,
        gateAutoRetried: { failedBuildId: 'build-1', at: retryAt },
      })),
    });
    const record = makeRecord({
      costs: [
        { kind: 'gate_run', at: DELIVERED_AT, by: 'cloud-build', ref: 'build-1', version: 'v1' },
        { kind: 'gate_run', at: retryAt, by: 'cloud-build', ref: 'build-2', version: 'v1' },
      ],
    });

    const transition = await createGateCrashProbe(d)(record);
    expect(transition).toMatchObject({ to: 'needs_changes', reason: 'gate_crashed' });
    expect(d.claimGateAutoRetry).not.toHaveBeenCalled();
    expect(d.retryGate).not.toHaveBeenCalled();
    expect(d.putGateCrash).toHaveBeenCalledWith('demo-game', 'v1', expect.objectContaining({ buildId: 'build-2' }));
  });
});

describe('GamesStore claimGateAutoRetry and clearGateCrash', () => {
  function setup(initial: Partial<VersionManifest> = {}) {
    let manifest: VersionManifest = {
      slug: 'demo',
      version: 'v1',
      jobId: 7,
      roundGeneration: 2,
      createdAt: DELIVERED_AT,
      sourceFiles: ['game.ts'],
      deliveryMode: 'publish',
      ...initial,
    };
    let generation = 1;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        expect(new URL(String(_url)).searchParams.get('ifGenerationMatch')).toBe(String(generation));
        manifest = JSON.parse(Buffer.from(init.body as Uint8Array).toString('utf8')) as VersionManifest;
        generation += 1;
        return new Response('{}');
      }
      return new Response(JSON.stringify(manifest), { headers: { 'x-goog-generation': String(generation) } });
    });
    const store = createGcsGamesStore({
      bucket: 'b',
      fetchImpl,
      now: () => FIRST_PROBE_NOW,
      getAccessToken: async () => 't',
      readRetry: { sleep: async () => {} },
    });
    return { store, manifest: () => manifest };
  }

  it('claims auto-retry exactly once using generation match', async () => {
    const { store, manifest } = setup();
    expect(await store.claimGateAutoRetry!('demo', 'v1', 'build-1')).toBe(true);
    expect(manifest().gateAutoRetried).toEqual({
      failedBuildId: 'build-1',
      at: new Date(FIRST_PROBE_NOW).toISOString(),
    });
    expect(await store.claimGateAutoRetry!('demo', 'v1', 'build-1')).toBe(false);
  });

  it('clears gateCrash atomically and stamps gateRetriedAt', async () => {
    const { store, manifest } = setup({
      gateCrash: { buildId: 'build-1', ranAt: DELIVERED_AT, status: 'crashed' },
    });
    const cleared = await store.clearGateCrash!('demo', 'v1');
    expect(cleared?.gateCrash).toBeUndefined();
    expect(cleared?.gateRetriedAt).toBe(new Date(FIRST_PROBE_NOW).toISOString());
    expect(manifest().gateCrash).toBeUndefined();
    expect(await store.clearGateCrash!('demo', 'v1')).toBeNull();
  });
});
