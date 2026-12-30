import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { GamesStore, VersionManifest } from './games-store.js';
import type { GcsObjectStore } from './gcs-sign.js';
import {
  GATE_GPU_CAPTURE_POLL_PATH,
  GATE_GPU_CAPTURE_PREPARE_PATH,
  GATE_GPU_CAPTURE_RUN_PATH,
  mapV2Execution,
  registerGateGpuCaptureRoutes,
  validateUploadReceipt,
  type CloudRunApi,
} from './gate-gpu-capture-routes.js';
import { mintGateVerdictToken } from './gate-verdict-token.js';

const SECRET = 'gpu-capture-test-secret';
const JOB = 'projects/gamedevpl/locations/europe-west1/jobs/gpu-capture-test';
const BUCKET = 'gpu-capture-test-bucket';
const RUN_ID = 'gate-11111111-2222-3333-4444-555555555555';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const NOW_SEC = 1_767_000_000;
const NOW_MS = NOW_SEC * 1000;

function manifest(overrides: Partial<VersionManifest> = {}): VersionManifest {
  return {
    slug: 'apex-sprint',
    version: 'v1',
    createdAt: new Date(NOW_MS - 60_000).toISOString(),
    jobId: 1_000_001,
    sourceFiles: ['SPEC.md', 'game.ts'],
    ...overrides,
  };
}

function buildApp(opts: {
  manifest?: VersionManifest | null;
  jobEnv?: Array<{ name: string; value: string }>;
  executions?: unknown[];
  runApi?: CloudRunApi;
  receipt?: string | null;
  maxActive?: number;
  maxPerDay?: number;
}) {
  const app = Fastify();
  const store: Pick<GamesStore, 'getManifest'> = {
    getManifest: vi.fn(async () => (opts.manifest === undefined ? manifest() : opts.manifest)),
  };
  const bucketStore: GcsObjectStore = {
    readObject: vi.fn(async () => (opts.receipt == null ? null : Buffer.from(opts.receipt))),
    objectExists: vi.fn(async () => true),
    signReadUrl: vi.fn(async (name: string) => `https://storage.googleapis.com/read/${name}`),
    signUploadUrl: vi.fn(async (name: string) => `https://storage.googleapis.com/upload/${name}`),
  };
  const runApi =
    opts.runApi ??
    vi.fn<CloudRunApi>(async (method, url) => {
      if (method === 'GET' && url.endsWith(JOB)) {
        return {
          template: {
            template: {
              containers: [
                {
                  env: opts.jobEnv ?? [
                    { name: 'CAPTURE_INPUT_BUCKET', value: BUCKET },
                    { name: 'SPIKE_INTERPRETER_HASH', value: HASH_A },
                  ],
                },
              ],
            },
          },
        };
      }
      if (method === 'GET' && url.includes('/executions?pageSize=')) {
        return { executions: opts.executions ?? [] };
      }
      if (method === 'POST' && url.endsWith(':run')) {
        return { metadata: { name: `${JOB}/executions/gpu-exec-123` } };
      }
      if (method === 'GET' && url.includes('/executions/gpu-exec-123')) {
        return {
          name: `${JOB}/executions/gpu-exec-123`,
          createTime: new Date(NOW_MS - 30_000).toISOString(),
          startTime: new Date(NOW_MS - 25_000).toISOString(),
          completionTime: new Date(NOW_MS - 1_000).toISOString(),
          succeededCount: 1,
          failedCount: null,
          cancelledCount: null,
          conditions: [{ type: 'Completed', state: 'CONDITION_SUCCEEDED' }],
        };
      }
      throw new Error(`unexpected ${method} ${url}`);
    });
  registerGateGpuCaptureRoutes(app, {
    store,
    secret: SECRET,
    job: JOB,
    runApi,
    createBucketStore: () => bucketStore,
    now: () => NOW_MS,
    maxActive: opts.maxActive,
    maxPerDay: opts.maxPerDay,
  });
  return { app, store, bucketStore, runApi };
}

function token(kind: 'gate' | 'preview' | 'health' = 'gate', slug = 'apex-sprint', version = 'v1') {
  return mintGateVerdictToken(slug, version, SECRET, kind, NOW_SEC);
}

describe('validateUploadReceipt', () => {
  it('accepts valid receipts with result.json and media artifacts', () => {
    const raw = JSON.stringify({ uploaded: { 'result.json': HASH_A, 'clip.mp4': HASH_B } });
    expect(validateUploadReceipt(raw)).toEqual({ uploaded: { 'result.json': HASH_A, 'clip.mp4': HASH_B } });
  });

  it.each([
    ['invalid json', '{bad'],
    ['missing result.json', JSON.stringify({ uploaded: { 'clip.mp4': HASH_A } })],
    ['reserved file', JSON.stringify({ uploaded: { 'result.json': HASH_A, 'bundle.json': HASH_B } })],
    ['path traversal', JSON.stringify({ uploaded: { 'result.json': HASH_A, '../x.png': HASH_B } })],
    ['bad digest', JSON.stringify({ uploaded: { 'result.json': 'short' } })],
    ['bad extension', JSON.stringify({ uploaded: { 'result.json': HASH_A, 'evil.js': HASH_B } })],
  ])('rejects %s', (_label, raw) => {
    expect(validateUploadReceipt(raw)).toBeNull();
  });
});

describe('mapV2Execution', () => {
  it('maps succeeded v2 execution to v1-compatible shape', () => {
    const mapped = mapV2Execution(
      {
        name: `${JOB}/executions/gpu-exec-1`,
        createTime: '2026-12-30T00:00:00Z',
        completionTime: '2026-12-30T00:02:00Z',
        succeededCount: 1,
        conditions: [{ type: 'Completed', state: 'CONDITION_SUCCEEDED', message: 'ok' }],
      },
      'fallback',
    );
    expect(mapped.completed).toBe(true);
    expect(mapped.succeeded).toBe(true);
    expect(mapped.executionBody).toMatchObject({
      metadata: { name: 'gpu-exec-1' },
      status: {
        succeededCount: 1,
        failedCount: 0,
        cancelledCount: 0,
        conditions: [{ type: 'Completed', status: 'True', message: 'ok' }],
      },
    });
  });

  it('marks incomplete execution as not done', () => {
    const mapped = mapV2Execution({ name: `${JOB}/executions/gpu-exec-2`, runningCount: 1 }, 'fallback');
    expect(mapped.completed).toBe(false);
    expect(mapped.succeeded).toBe(false);
  });
});

describe('gate gpu capture routes', () => {
  it('rejects preview lane tokens and scope mismatches', async () => {
    const { app } = buildApp({});
    const previewRes = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('preview')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A },
    });
    expect(previewRes.statusCode).toBe(403);

    const scopeRes = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('gate', 'other-game', 'v1')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A },
    });
    expect(scopeRes.statusCode).toBe(403);
  });

  it('returns 409 when verdict already recorded for lane', async () => {
    const { app } = buildApp({
      manifest: manifest({ gate: { green: true, ranAt: new Date(NOW_MS + 1000).toISOString() } }),
    });
    const res = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('gate')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A },
    });
    expect(res.statusCode).toBe(409);
  });

  it('returns 409 on prepare when interpreterHash mismatches worker image', async () => {
    const { app } = buildApp({});
    const res = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('gate')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A, interpreterHash: HASH_B },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'gpu renderer interpreter mismatch' });
  });

  it('returns 429 when active or daily execution caps are reached', async () => {
    const { app: busyApp } = buildApp({
      maxActive: 1,
      executions: [{ createTime: new Date(NOW_MS - 10_000).toISOString() }],
    });
    const busyRes = await busyApp.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('gate')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A, interpreterHash: HASH_A },
    });
    expect(busyRes.statusCode).toBe(429);

    const { app: dailyApp } = buildApp({
      maxPerDay: 1,
      executions: [
        { createTime: new Date(NOW_MS - 60_000).toISOString(), completionTime: new Date(NOW_MS - 30_000).toISOString() },
      ],
    });
    const dailyRes = await dailyApp.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_RUN_PATH,
      headers: { authorization: `Bearer ${token('gate')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A },
    });
    expect(dailyRes.statusCode).toBe(429);
  });

  it('prepares signed upload URL, runs job with overrides, and polls signed downloads', async () => {
    const receiptRaw = JSON.stringify({ uploaded: { 'result.json': HASH_A, 'clip.mp4': HASH_B } });
    const { app, runApi } = buildApp({ receipt: receiptRaw });
    const auth = { authorization: `Bearer ${token('gate')}` };

    const prepRes = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: auth,
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A, interpreterHash: HASH_A },
    });
    expect(prepRes.statusCode).toBe(200);
    expect(prepRes.json()).toMatchObject({
      bucket: BUCKET,
      inputUri: `gs://${BUCKET}/inputs/${RUN_ID}/bundle.json`,
      uploadUrl: `https://storage.googleapis.com/upload/inputs/${RUN_ID}/bundle.json`,
    });

    const runRes = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_RUN_PATH,
      headers: auth,
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A },
    });
    expect(runRes.statusCode).toBe(200);
    expect(runRes.json()).toEqual({ execution: 'gpu-exec-123' });
    expect(runApi).toHaveBeenCalledWith(
      'POST',
      `https://run.googleapis.com/v2/${JOB}:run`,
      expect.objectContaining({
        overrides: expect.objectContaining({
          taskCount: 1,
          timeout: '600s',
          containerOverrides: [
            {
              env: [
                { name: 'SPIKE_MODE', value: 'remote' },
                { name: 'SPIKE_CONFIGS', value: 'pw-chromium:gl-egl' },
                { name: 'SPIKE_RUN_ID', value: RUN_ID },
                { name: 'CAPTURE_INPUT_URI', value: `gs://${BUCKET}/inputs/${RUN_ID}/bundle.json` },
                { name: 'CAPTURE_INPUT_SHA256', value: HASH_A },
              ],
            },
          ],
        }),
      }),
    );

    const pollRes = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_POLL_PATH,
      headers: auth,
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, execution: 'gpu-exec-123' },
    });
    expect(pollRes.statusCode).toBe(200);
    expect(pollRes.json()).toMatchObject({
      done: true,
      succeeded: true,
      receiptRaw,
      downloadUrls: {
        'result.json': `https://storage.googleapis.com/read/${RUN_ID}/gpu-exec-123/result.json`,
        'clip.mp4': `https://storage.googleapis.com/read/${RUN_ID}/gpu-exec-123/clip.mp4`,
      },
    });
  });

  it('allows health lane runs when health verdict is not yet recorded', async () => {
    const { app } = buildApp({
      manifest: manifest({ gate: { green: true, ranAt: new Date(NOW_MS + 1000).toISOString() } }),
    });
    const res = await app.inject({
      method: 'POST',
      url: GATE_GPU_CAPTURE_PREPARE_PATH,
      headers: { authorization: `Bearer ${token('health')}` },
      payload: { slug: 'apex-sprint', version: 'v1', runId: RUN_ID, sha256: HASH_A, interpreterHash: HASH_A },
    });
    expect(res.statusCode).toBe(200);
  });
});
