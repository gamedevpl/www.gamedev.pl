import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GateGpuCaptureClient } from './gate-gpu-capture-client.js';
import type { GateRunnerDeps } from './gate-runner.js';

const MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
const DEFAULT_POLL_MS = 5_000;
const DEFAULT_MAX_WAIT_MS = 660_000;
const NOT_3D_RE = /2D canvas games are not supported|requires a Scene3D capture plan/i;
const INTERPRETER_FILES = [
  'tools/capture.ts',
  'tools/lib/capture-plan.ts',
  'tools/lib/browser-pointer.ts',
  'tools/lib/chrome.ts',
] as const;

const PUBLISH_SCRIPT =
  'import { readFileSync } from "node:fs"; ' +
  'import { publishRemoteMedia } from "./tools/lib/remote-media.ts"; ' +
  'const out = process.argv[1]; ' +
  'publishRemoteMedia(out, JSON.parse(readFileSync(out + "/remote-state.json", "utf8")));';

function sha256Hex(body: Buffer | string): string {
  return createHash('sha256').update(body).digest('hex');
}

export async function computeHarnessInterpreterHash(harness: string): Promise<string | null> {
  try {
    const hashes = await Promise.all(
      INTERPRETER_FILES.map(async (rel) => sha256Hex(await readFile(path.join(harness, rel)))),
    );
    return sha256Hex(hashes.join(':'));
  } catch {
    return null;
  }
}

export type GateGpuCaptureResult =
  | { captured: true; execution: string; durationMs: number }
  | { captured: false; reason: string };

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Fail-open GPU capture for 3D games; falls back to local SwiftShader.
export async function runGateGpuCapture(input: {
  client: GateGpuCaptureClient;
  run: GateRunnerDeps['run'];
  afterMaterialize?: GateRunnerDeps['afterMaterialize'];
  slug: string;
  version: string;
  harness: string;
  log?: (message: string) => void;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<GateGpuCaptureResult> {
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? defaultSleep;
  const pollIntervalMs = input.pollIntervalMs ?? DEFAULT_POLL_MS;
  const maxWaitMs = input.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  const startedAt = now();
  const { client, run, afterMaterialize, slug, version, harness, log } = input;
  let outDir: string | null = null;

  try {
    outDir = await mkdtemp(path.join(tmpdir(), 'gate-gpu-'));
    await afterMaterialize?.(outDir);

    const prepCmd = await run(
      'node',
      [
        '--import',
        'tsx',
        'tools/capture-remote.ts',
        slug,
        '--media',
        '--prepare-only',
        '--project',
        'gamedevpl',
        '--region',
        'europe-west1',
        '--job',
        'gate',
        '--bucket',
        'gate',
        '--out',
        outDir,
      ],
      harness,
    );
    if (prepCmd.code !== 0) {
      if (NOT_3D_RE.test(prepCmd.output)) return { captured: false, reason: 'not-3d' };
      log?.(`gpu capture prepare skipped for ${slug}@${version}: ${prepCmd.output.trim().slice(-240)}`);
      return { captured: false, reason: 'prepare-failed' };
    }

    const bundleBytes = await readFile(path.join(outDir, 'bundle.json'));
    if (bundleBytes.length === 0 || bundleBytes.length > MAX_BUNDLE_BYTES) {
      return { captured: false, reason: 'bundle-size' };
    }
    const rawState = JSON.parse(await readFile(path.join(outDir, 'remote-state.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const sha256 = sha256Hex(bundleBytes);
    const runId = `gate-${randomUUID()}`;
    const interpreterHash = await computeHarnessInterpreterHash(harness);

    const prepared = await client.prepare({
      slug,
      version,
      runId,
      sha256,
      ...(interpreterHash ? { interpreterHash } : {}),
    });
    await client.uploadBundle(prepared.uploadUrl, prepared.headers, bundleBytes);
    const { execution } = await client.run({ slug, version, runId, sha256 });
    log?.(`gpu capture started for ${slug}@${version} (${execution})`);

    const deadline = now() + maxWaitMs;
    let polled;
    while (true) {
      polled = await client.poll({ slug, version, runId, execution });
      if (polled.done) break;
      if (now() >= deadline) {
        log?.(`gpu capture timeout for ${slug}@${version} (${execution})`);
        return { captured: false, reason: 'timeout' };
      }
      await sleep(pollIntervalMs);
    }
    if (!polled.succeeded) {
      log?.(`gpu capture execution failed for ${slug}@${version} (${execution})`);
      return { captured: false, reason: 'execution-failed' };
    }

    const entries = Object.entries(polled.receipt.uploaded);
    const downloaded = await Promise.all(
      entries.map(async ([name, expectedDigest]) => {
        const body = await client.downloadArtifact(polled.downloadUrls[name]);
        if (sha256Hex(body) !== expectedDigest) throw new Error(`artifact hash mismatch: ${name}`);
        return [name, body] as const;
      }),
    );

    const resultEntry = downloaded.find(([name]) => name === 'result.json');
    if (!resultEntry) return { captured: false, reason: 'missing-result' };
    const resultJson = JSON.parse(resultEntry[1].toString('utf8')) as {
      ok?: boolean;
      execution?: string;
      runId?: string;
      remote?: { sha256?: string };
    };
    if (
      resultJson.ok !== true ||
      resultJson.execution !== execution ||
      resultJson.runId !== runId ||
      resultJson.remote?.sha256 !== sha256
    ) {
      return { captured: false, reason: 'result-identity' };
    }

    const nextState = { ...rawState, id: runId, bucket: prepared.bucket, execution, phase: 'submitted' };
    await Promise.all([
      ...downloaded.map(([name, body]) => writeFile(path.join(outDir!, name), body)),
      writeFile(path.join(outDir, 'execution.json'), JSON.stringify(polled.executionBody, null, 2) + '\n'),
      writeFile(path.join(outDir, 'upload-receipt.json'), polled.receiptRaw),
      writeFile(path.join(outDir, 'remote-state.json'), JSON.stringify(nextState, null, 2) + '\n'),
    ]);
    await afterMaterialize?.(outDir);

    const publish = await run('node', ['--input-type=module', '--import', 'tsx', '-e', PUBLISH_SCRIPT, outDir], harness);
    if (publish.code !== 0) {
      log?.(`gpu capture publish failed for ${slug}@${version}: ${publish.output.trim().slice(-240)}`);
      return { captured: false, reason: 'publish-failed' };
    }

    const durationMs = now() - startedAt;
    log?.(`gpu capture succeeded for ${slug}@${version} (${execution} in ${Math.round(durationMs / 1000)}s)`);
    return { captured: true, execution, durationMs };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log?.(`gpu capture fallback to CPU for ${slug}@${version}: ${message}`);
    return { captured: false, reason: 'error' };
  } finally {
    if (outDir) await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}
