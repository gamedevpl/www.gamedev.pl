import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { InMemoryStore } from '../store/in-memory.js';
import { mintToken } from '../platform/submission-token.js';
import { registerRetryGateRoute } from './retry-gate-route.js';

const SECRET = 'test-secret-for-retry-gate';
const NOW = Date.parse('2026-12-06T12:30:00.000Z');
const CREATED_AT = '2026-12-06T11:00:00.000Z';

function buildManifest(overrides: Partial<VersionManifest> = {}): VersionManifest {
  return {
    slug: 'demo-game',
    version: 'v1',
    jobId: 1001,
    roundGeneration: 1,
    createdAt: CREATED_AT,
    sourceFiles: ['SPEC.md', 'game.ts'],
    deliveryMode: 'publish',
    gateCrash: { buildId: 'build-1', ranAt: '2026-12-06T11:15:00.000Z', status: 'crashed' },
    ...overrides,
  };
}

async function setup(
  options: {
    manifest?: VersionManifest | null;
    uid?: string;
    state?: 'needs_changes' | 'submitted' | 'published';
    gateTrigger?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const store = new InMemoryStore();
  await store.createSubmission(1001, 'u:owner', 'Demo Game');
  await store.setSubmissionSlug(1001, 'demo-game');
  await store.setSubmissionDeliveredVersion(1001, 'v1');
  if (options.state === 'published') {
    await store.recordJobTransition(1001, { to: 'published', at: '2026-12-06T11:15:00.000Z', by: 'creator' });
  } else {
    await store.recordJobTransition(1001, {
      to: options.state ?? 'needs_changes',
      at: '2026-12-06T11:15:00.000Z',
      by: 'gate',
      reason: 'gate_crashed',
    });
  }

  let storedManifest = options.manifest === undefined ? buildManifest() : options.manifest;
  const putGateCrash = vi.fn(
    async (_slug: string, _version: string, crash: NonNullable<VersionManifest['gateCrash']>) => {
      if (!storedManifest) return false;
      storedManifest = { ...storedManifest, gateCrash: crash };
      return true;
    },
  );
  const gamesStore = {
    getManifest: vi.fn(async () => storedManifest),
    clearGateCrash: vi.fn(async () => {
      if (!storedManifest || storedManifest.gate || storedManifest.previewGate || !storedManifest.gateCrash) {
        return null;
      }
      const next = { ...storedManifest, gateRetriedAt: new Date(NOW).toISOString() };
      delete next.gateCrash;
      storedManifest = next;
      return next;
    }),
    putGateCrash,
  } as unknown as GamesStore;

  const gateTrigger = options.gateTrigger ?? vi.fn(async () => ({ buildId: 'build-2' }));
  const invalidateStatusCache = vi.fn();

  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    (request as typeof request & { user?: { uid: string } }).user = { uid: options.uid ?? 'u:owner' };
  });
  registerRetryGateRoute(app, {
    store,
    gamesStore,
    submissionTokenSecret: SECRET,
    now: () => NOW,
    checkUserAccess: () => true,
    invalidateStatusCache,
    gateTrigger,
  });

  const token = mintToken(1001, SECRET);
  return {
    app,
    store,
    gamesStore,
    gateTrigger,
    invalidateStatusCache,
    token,
    putGateCrash,
    manifest: () => storedManifest,
  };
}

describe('POST /api/submissions/:token/retry-gate', () => {
  it('clears gateCrash, retriggers the publish gate, records cost, and transitions to submitted', async () => {
    const { app, store, gateTrigger, invalidateStatusCache, token, manifest } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: `/api/submissions/${token}/retry-gate`,
      payload: { version: 'v1' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, version: 'v1', buildId: 'build-2' });
    expect(manifest()?.gateCrash).toBeUndefined();
    expect(manifest()?.gateRetriedAt).toBe(new Date(NOW).toISOString());
    expect(gateTrigger).toHaveBeenCalledWith({ jobId: 1001, slug: 'demo-game', version: 'v1' });
    expect(invalidateStatusCache).toHaveBeenCalledWith(1001);

    const updated = await store.getSubmission(1001);
    expect(updated?.state).toBe('submitted');
    expect(updated?.transitions?.at(-1)).toMatchObject({ to: 'submitted', by: 'creator', reason: 'gate_retried' });
    expect(updated?.costs?.at(-1)).toMatchObject({ kind: 'gate_run', ref: 'build-2', version: 'v1' });
  });

  it('triggers preview mode and transitions to building for crashed preview versions', async () => {
    const { app, store, gateTrigger, token } = await setup({
      manifest: buildManifest({ deliveryMode: 'preview' }),
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/submissions/${token}/retry-gate`,
      payload: { version: 'v1' },
    });

    expect(res.statusCode).toBe(200);
    expect(gateTrigger).toHaveBeenCalledWith({
      jobId: 1001,
      slug: 'demo-game',
      version: 'v1',
      mode: 'preview',
    });
    expect((await store.getSubmission(1001))?.state).toBe('building');
  });

  it('refuses non-owners with 403', async () => {
    const { app, token, gateTrigger } = await setup({ uid: 'u:stranger' });
    const res = await app.inject({
      method: 'POST',
      url: `/api/submissions/${token}/retry-gate`,
      payload: { version: 'v1' },
    });

    expect(res.statusCode).toBe(403);
    expect(gateTrigger).not.toHaveBeenCalled();
  });

  it('refuses versions that already have a verdict or are not crashed with 409', async () => {
    const verified = await setup({
      manifest: buildManifest({ gate: { green: true, ranAt: CREATED_AT }, gateCrash: undefined }),
    });
    expect(
      (await verified.app.inject({ method: 'POST', url: `/api/submissions/${verified.token}/retry-gate` })).statusCode,
    ).toBe(409);

    const pending = await setup({ manifest: buildManifest({ gateCrash: undefined }) });
    expect(
      (await pending.app.inject({ method: 'POST', url: `/api/submissions/${pending.token}/retry-gate` })).statusCode,
    ).toBe(409);
  });

  it('restores gateCrash and returns 503 if the gate trigger refuses', async () => {
    const { app, token, putGateCrash, manifest } = await setup({
      gateTrigger: vi.fn(async () => ({})),
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/submissions/${token}/retry-gate`,
      payload: { version: 'v1' },
    });

    expect(res.statusCode).toBe(503);
    expect(putGateCrash).toHaveBeenCalledOnce();
    expect(manifest()?.gateCrash?.buildId).toBe('build-1');
  });
});
