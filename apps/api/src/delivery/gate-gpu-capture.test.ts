import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GateGpuCaptureClient } from './gate-gpu-capture-client.js';
import { computeHarnessInterpreterHash, runGateGpuCapture } from './gate-gpu-capture.js';
import { runGate } from './gate-runner.js';
import type { GamesStore } from './games-store.js';

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

const tempDirs: string[] = [];

async function makeHarness(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'gate-gpu-harness-'));
  tempDirs.push(dir);
  await mkdir(path.join(dir, 'tools/lib'), { recursive: true });
  await writeFile(path.join(dir, 'tools/capture.ts'), 'capture');
  await writeFile(path.join(dir, 'tools/lib/capture-plan.ts'), 'plan');
  await writeFile(path.join(dir, 'tools/lib/browser-pointer.ts'), 'pointer');
  await writeFile(path.join(dir, 'tools/lib/chrome.ts'), 'chrome');
  return dir;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function makeClient(overrides: Partial<GateGpuCaptureClient> = {}): GateGpuCaptureClient {
  return {
    prepare: vi.fn(async ({ runId }) => ({
      uploadUrl: 'https://upload.example/bundle',
      headers: { 'content-type': 'application/json' },
      inputUri: `gs://bucket/inputs/${runId}/bundle.json`,
      bucket: 'bucket',
    })),
    uploadBundle: vi.fn(async () => undefined),
    run: vi.fn(async () => ({ execution: 'gpu-exec-1' })),
    poll: vi.fn(async () => ({ done: false as const })),
    downloadArtifact: vi.fn(async () => Buffer.alloc(0)),
    ...overrides,
  };
}

describe('computeHarnessInterpreterHash', () => {
  it('hashes the four interpreter files deterministically', async () => {
    const harness = await makeHarness();
    const expected = sha256(
      [sha256('capture'), sha256('plan'), sha256('pointer'), sha256('chrome')].join(':'),
    );
    expect(await computeHarnessInterpreterHash(harness)).toBe(expected);
  });

  it('returns null when an interpreter file is missing', async () => {
    const empty = await mkdtemp(path.join(tmpdir(), 'gate-gpu-empty-'));
    tempDirs.push(empty);
    expect(await computeHarnessInterpreterHash(empty)).toBeNull();
  });
});

describe('runGateGpuCapture', () => {
  it('returns not-3d without calling the API for 2D games', async () => {
    const harness = await makeHarness();
    const client = makeClient();
    const run = vi.fn(async () => ({
      code: 1,
      output: 'Remote GPU capture supports Scene3D games using gfx3d; 2D canvas games are not supported',
    }));

    const res = await runGateGpuCapture({
      client,
      run,
      slug: 'airtime',
      version: 'v1',
      harness,
    });

    expect(res).toEqual({ captured: false, reason: 'not-3d' });
    expect(client.prepare).not.toHaveBeenCalled();
    expect(client.run).not.toHaveBeenCalled();
  });

  it('uploads bundle, polls, verifies hashes, and invokes publishRemoteMedia', async () => {
    const harness = await makeHarness();
    const bundleBytes = Buffer.from('{"protocol":"gamedev-media-v1"}');
    const bundleHash = sha256(bundleBytes);
    const clipBytes = Buffer.from('mp4-bytes');
    let capturedRunId = '';
    let publishedState: Record<string, unknown> | null = null;

    const client = makeClient({
      prepare: vi.fn(async ({ runId }) => {
        capturedRunId = runId;
        return {
          uploadUrl: 'https://upload.example/bundle',
          headers: { 'content-type': 'application/json' },
          inputUri: `gs://gpu-bucket/inputs/${runId}/bundle.json`,
          bucket: 'gpu-bucket',
        };
      }),
      poll: vi
        .fn()
        .mockResolvedValueOnce({ done: false })
        .mockImplementationOnce(async () => {
          const resultBytes = Buffer.from(
            JSON.stringify({ ok: true, execution: 'gpu-exec-1', runId: capturedRunId, remote: { sha256: bundleHash } }),
          );
          const uploaded = { 'result.json': sha256(resultBytes), 'clip.mp4': sha256(clipBytes) };
          return {
            done: true,
            succeeded: true,
            executionBody: { metadata: { name: 'gpu-exec-1' }, status: { succeededCount: 1 } },
            receiptRaw: JSON.stringify({ uploaded }),
            receipt: { uploaded },
            downloadUrls: {
              'result.json': 'https://dl.example/result.json',
              'clip.mp4': 'https://dl.example/clip.mp4',
            },
          };
        }),
      downloadArtifact: vi.fn(async (url: string) => {
        if (url.endsWith('clip.mp4')) return clipBytes;
        return Buffer.from(
          JSON.stringify({ ok: true, execution: 'gpu-exec-1', runId: capturedRunId, remote: { sha256: bundleHash } }),
        );
      }),
    });

    const run = vi.fn(async (_cmd: string, args: string[]) => {
      if (args.includes('--prepare-only')) {
        const outDir = args[args.indexOf('--out') + 1];
        await writeFile(path.join(outDir, 'bundle.json'), bundleBytes);
        await writeFile(path.join(outDir, 'remote-state.json'), JSON.stringify({ version: 1, phase: 'prepared' }));
        return { code: 0, output: '{"prepared":true}' };
      }
      const outDir = args[args.length - 1];
      publishedState = JSON.parse(await readFile(path.join(outDir, 'remote-state.json'), 'utf8'));
      expect(await readFile(path.join(outDir, 'clip.mp4'))).toEqual(clipBytes);
      return { code: 0, output: '' };
    });

    const afterMaterialize = vi.fn(async () => undefined);
    const res = await runGateGpuCapture({
      client,
      run,
      afterMaterialize,
      slug: 'apex-sprint',
      version: 'v1',
      harness,
      pollIntervalMs: 1,
      sleep: async () => undefined,
    });

    expect(res.captured).toBe(true);
    expect(client.prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'apex-sprint',
        version: 'v1',
        sha256: bundleHash,
        interpreterHash: await computeHarnessInterpreterHash(harness),
      }),
    );
    expect(client.uploadBundle).toHaveBeenCalledWith(
      'https://upload.example/bundle',
      { 'content-type': 'application/json' },
      bundleBytes,
    );
    expect(publishedState).toMatchObject({
      version: 1,
      id: capturedRunId,
      bucket: 'gpu-bucket',
      execution: 'gpu-exec-1',
      phase: 'submitted',
    });
    expect(afterMaterialize).toHaveBeenCalledTimes(2);
  });

  it('fails open when prepare API rejects with 409 interpreter mismatch', async () => {
    const harness = await makeHarness();
    const client = makeClient({
      prepare: vi.fn(async () => {
        throw new Error('gpu capture prepare 409: mismatch');
      }),
    });
    const run = vi.fn(async (_cmd: string, args: string[]) => {
      const outDir = args[args.indexOf('--out') + 1];
      await writeFile(path.join(outDir, 'bundle.json'), Buffer.from('{}'));
      await writeFile(path.join(outDir, 'remote-state.json'), JSON.stringify({ version: 1 }));
      return { code: 0, output: '' };
    });
    const log = vi.fn();

    const res = await runGateGpuCapture({ client, run, slug: 'apex-sprint', version: 'v1', harness, log });

    expect(res).toEqual({ captured: false, reason: 'error' });
    expect(client.run).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('fallback to CPU'));
  });
});

describe('runGate GPU capture integration', () => {
  it('skips GPU capture when GATE_GPU_CAPTURE=0', async () => {
    vi.stubEnv('GATE_GPU_CAPTURE', '0');
    const harness = await makeHarness();
    const gpuCapture = makeClient();
    const store = {
      getManifest: async () => ({
        slug: 'apex-sprint',
        version: 'v1',
        createdAt: '2026-12-30T00:00:00Z',
        jobId: 1_000_001,
        sourceFiles: ['SPEC.md', 'game.ts'],
      }),
      getSourceFile: async () => 'src',
      putDerivedArtifact: async () => undefined,
      getDerivedArtifact: async () => null,
      listVersions: async () => [],
      getKitRegistry: async () => null,
    } as unknown as GamesStore;
    const run = vi.fn(async () => ({ code: 0, output: 'ok' }));

    const outcome = await runGate('apex-sprint', 'v1', {
      store,
      gpuCapture,
      prepareHarness: async () => harness,
      run,
      assembleBundle: async () => '<!doctype html>ok',
    });

    expect(outcome.green).toBe(true);
    expect(gpuCapture.prepare).not.toHaveBeenCalled();
  });
});
