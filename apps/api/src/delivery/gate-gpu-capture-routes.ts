import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';
import { readBearerToken } from '../platform/bearer.js';
import type { GamesStore } from './games-store.js';
import { createGcsObjectStore, type GcsObjectStore } from './gcs-sign.js';
import { gcsUploadHeaders } from './gcs-v4-sign.js';
import {
  GATE_VERDICT_TOKEN_TTL_SECONDS,
  InvalidGateVerdictTokenError,
  readGateVerdictToken,
  type GateVerdictClaims,
} from './gate-verdict-token.js';

export const GATE_GPU_CAPTURE_PREPARE_PATH = '/api/internal/gate-gpu-capture/prepare';
export const GATE_GPU_CAPTURE_RUN_PATH = '/api/internal/gate-gpu-capture/run';
export const GATE_GPU_CAPTURE_POLL_PATH = '/api/internal/gate-gpu-capture/poll';

const JOB_NAME_RE = /^projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/jobs\/[a-z0-9-]+$/;
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9._-]{2,221}$/;
const RUN_ID_RE = /^gate-[a-z0-9-]{8,54}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const EXEC_NAME_RE = /^[a-z][a-z0-9-]{2,62}$/;
const ARTIFACT_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,220}\.(png|mp4|json)$/;
const RESERVED_ARTIFACTS = new Set(['bundle.json', 'remote-state.json', 'upload-receipt.json', 'execution.json']);
const URL_TTL_SECONDS = 10 * 60;
const JOB_CACHE_MS = 60_000;
const MAX_RECEIPT_ENTRIES = 100;

const PrepareSchema = z.object({
  slug: z.string().min(1),
  version: z.string().min(1),
  runId: z.string().regex(RUN_ID_RE),
  sha256: z.string().regex(HEX64_RE),
  interpreterHash: z.string().regex(HEX64_RE).optional(),
});

const RunSchema = z.object({
  slug: z.string().min(1),
  version: z.string().min(1),
  runId: z.string().regex(RUN_ID_RE),
  sha256: z.string().regex(HEX64_RE),
});

const PollSchema = z.object({
  slug: z.string().min(1),
  version: z.string().min(1),
  runId: z.string().regex(RUN_ID_RE),
  execution: z.string().regex(EXEC_NAME_RE),
});

export type CloudRunApi = (method: 'GET' | 'POST', url: string, body?: unknown) => Promise<unknown>;

export interface GateGpuCaptureRoutesOptions {
  store: Pick<GamesStore, 'getManifest'>;
  secret?: string;
  job?: string;
  runApi?: CloudRunApi;
  createBucketStore?: (bucket: string) => GcsObjectStore;
  now?: () => number;
  maxActive?: number;
  maxPerDay?: number;
}

interface JobMeta {
  bucket: string;
  interpreterHash?: string;
  fetchedAt: number;
}

interface V2Condition {
  type?: string;
  state?: string;
  reason?: string;
  message?: string;
}

interface V2Execution {
  name?: string;
  createTime?: string;
  startTime?: string;
  completionTime?: string;
  succeededCount?: number | null;
  failedCount?: number | null;
  cancelledCount?: number | null;
  runningCount?: number | null;
  conditions?: V2Condition[];
}

export interface ValidatedReceipt {
  uploaded: Record<string, string>;
}

function positiveIntEnv(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function extractJobMeta(raw: unknown, nowMs: number): JobMeta | null {
  const job = raw as { template?: { template?: { containers?: Array<{ env?: Array<{ name?: string; value?: string }> }> } } };
  const env = job?.template?.template?.containers?.[0]?.env ?? [];
  const get = (name: string) => env.find((item) => item.name === name)?.value?.trim();
  const bucket = get('CAPTURE_INPUT_BUCKET') || get('SPIKE_BUCKET') || '';
  if (!BUCKET_NAME_RE.test(bucket)) return null;
  const rawHash = get('SPIKE_INTERPRETER_HASH');
  const interpreterHash = rawHash && HEX64_RE.test(rawHash) ? rawHash : undefined;
  return { bucket, ...(interpreterHash ? { interpreterHash } : {}), fetchedAt: nowMs };
}

export function validateUploadReceipt(raw: string): ValidatedReceipt | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const uploaded = (parsed as { uploaded?: unknown })?.uploaded;
  if (!uploaded || typeof uploaded !== 'object' || Array.isArray(uploaded)) return null;
  const entries = Object.entries(uploaded as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_RECEIPT_ENTRIES) return null;
  const result: Record<string, string> = {};
  for (const [name, digest] of entries) {
    if (!ARTIFACT_NAME_RE.test(name) || RESERVED_ARTIFACTS.has(name)) return null;
    if (typeof digest !== 'string' || !HEX64_RE.test(digest)) return null;
    result[name] = digest;
  }
  if (!result['result.json']) return null;
  return { uploaded: result };
}

// Maps Cloud Run v2 execution status to v1-compatible shape for publishRemoteMedia.
export function mapV2Execution(exec: V2Execution, fallbackName: string): {
  completed: boolean;
  succeeded: boolean;
  executionBody: Record<string, unknown>;
} {
  const completedCond = exec.conditions?.find((c) => c.type === 'Completed');
  const condDone = completedCond?.state === 'CONDITION_SUCCEEDED' || completedCond?.state === 'CONDITION_FAILED';
  const completed = Boolean(exec.completionTime) || condDone;
  const succeededCount = Number(exec.succeededCount ?? 0);
  const failedCount = Number(exec.failedCount ?? 0);
  const cancelledCount = Number(exec.cancelledCount ?? 0);
  const succeeded = completed && succeededCount === 1 && failedCount === 0 && cancelledCount === 0;
  const shortName = exec.name?.replace(/^.*\/executions\//, '') || fallbackName;
  const conditions = (exec.conditions ?? []).map((c) => ({
    type: c.type,
    status: c.state === 'CONDITION_SUCCEEDED' ? 'True' : c.state === 'CONDITION_FAILED' ? 'False' : 'Unknown',
    ...(c.reason ? { reason: c.reason } : {}),
    ...(c.message ? { message: c.message } : {}),
  }));
  return {
    completed,
    succeeded,
    executionBody: {
      metadata: { name: shortName, ...(exec.createTime ? { creationTimestamp: exec.createTime } : {}) },
      status: {
        ...(exec.startTime ? { startTime: exec.startTime } : {}),
        ...(exec.completionTime ? { completionTime: exec.completionTime } : {}),
        succeededCount,
        failedCount,
        cancelledCount,
        conditions,
      },
    },
  };
}

function createDefaultRunApi(): CloudRunApi {
  let auth: GoogleAuth | undefined;
  return async (method, url, body) => {
    auth ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
    const client = await auth.getClient();
    const res = await client.request({ method, url, data: body });
    return res.data;
  };
}

export function registerGateGpuCaptureRoutes(app: FastifyInstance, options: GateGpuCaptureRoutesOptions): void {
  const secret = options.secret ?? process.env.SUBMISSION_TOKEN_SECRET?.trim();
  const job = options.job ?? process.env.REMOTE_CAPTURE_JOB?.trim() ?? '';
  const now = options.now ?? Date.now;
  const runApi = options.runApi ?? createDefaultRunApi();
  const createBucketStore = options.createBucketStore ?? ((bucket: string) => createGcsObjectStore({ bucket }));
  const maxActive = options.maxActive ?? positiveIntEnv(process.env.GATE_GPU_CAPTURE_MAX_ACTIVE, 2);
  const maxPerDay = options.maxPerDay ?? positiveIntEnv(process.env.GATE_GPU_CAPTURE_MAX_PER_DAY, 30);
  const bucketStores = new Map<string, GcsObjectStore>();
  let cachedJob: JobMeta | null = null;

  const getBucketStore = (bucket: string): GcsObjectStore => {
    let existing = bucketStores.get(bucket);
    if (!existing) {
      existing = createBucketStore(bucket);
      bucketStores.set(bucket, existing);
    }
    return existing;
  };

  const getJobMeta = async (): Promise<JobMeta | null> => {
    const current = now();
    if (cachedJob && current - cachedJob.fetchedAt < JOB_CACHE_MS) return cachedJob;
    const raw = await runApi('GET', `https://run.googleapis.com/v2/${job}`);
    const parsed = extractJobMeta(raw, current);
    if (parsed) cachedJob = parsed;
    return parsed;
  };

  const checkBudget = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const raw = (await runApi('GET', `https://run.googleapis.com/v2/${job}/executions?pageSize=200`)) as {
      executions?: V2Execution[];
    };
    const executions = Array.isArray(raw?.executions) ? raw.executions : [];
    const active = executions.filter((item) => !item.completionTime).length;
    if (active >= maxActive) return { ok: false, error: `gpu capture busy (${active} active)` };
    const dayAgo = now() - 24 * 3600 * 1000;
    const recent = executions.filter((item) => item.createTime && Date.parse(item.createTime) >= dayAgo).length;
    if (recent >= maxPerDay) return { ok: false, error: `gpu capture daily cap reached (${recent})` };
    return { ok: true };
  };

  const authorize = async (
    request: FastifyRequest,
    reply: FastifyReply,
    slug: string,
    version: string,
  ): Promise<GateVerdictClaims | null> => {
    if (!secret || !JOB_NAME_RE.test(job) || process.env.GATE_GPU_CAPTURE === '0') {
      await reply.status(503).send({ error: 'gate gpu capture is not configured' });
      return null;
    }
    const token = readBearerToken(request.headers.authorization);
    if (!token) {
      await reply.status(401).send({ error: 'gate capability required' });
      return null;
    }
    let claims: GateVerdictClaims;
    try {
      claims = readGateVerdictToken(token, secret, Math.floor(now() / 1000));
    } catch (error) {
      if (error instanceof InvalidGateVerdictTokenError) {
        await reply.status(401).send({ error: 'gate capability rejected' });
        return null;
      }
      throw error;
    }
    if (claims.kind === 'preview') {
      await reply.status(403).send({ error: 'gpu capture not allowed for this lane' });
      return null;
    }
    if (claims.slug !== slug || claims.version !== version) {
      await reply.status(403).send({ error: 'gate capability does not cover this version' });
      return null;
    }
    const manifest = await options.store.getManifest(claims.slug, claims.version);
    const verdict = claims.kind === 'health' ? manifest?.health : manifest?.gate;
    const mintedAtMs = (claims.exp - GATE_VERDICT_TOKEN_TTL_SECONDS) * 1000;
    if (!manifest || (verdict && Date.parse(verdict.ranAt) >= mintedAtMs)) {
      await reply.status(409).send({ error: 'this gate run has already recorded its verdict' });
      return null;
    }
    return claims;
  };

  app.post(GATE_GPU_CAPTURE_PREPARE_PATH, async (request, reply) => {
    const parsed = PrepareSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid gpu capture prepare request' });
    const { slug, version, runId, interpreterHash } = parsed.data;
    if (!(await authorize(request, reply, slug, version))) return;

    const meta = await getJobMeta();
    if (!meta) return reply.status(503).send({ error: 'gpu capture bucket unavailable' });
    if (meta.interpreterHash && interpreterHash && meta.interpreterHash !== interpreterHash) {
      return reply.status(409).send({ error: 'gpu renderer interpreter mismatch' });
    }
    const budget = await checkBudget();
    if (!budget.ok) return reply.status(429).send({ error: budget.error });

    const store = getBucketStore(meta.bucket);
    if (!store.signUploadUrl) return reply.status(503).send({ error: 'upload signing unavailable' });
    const object = `inputs/${runId}/bundle.json`;
    const uploadUrl = await store.signUploadUrl(object, 'application/json', URL_TTL_SECONDS);
    return reply.send({
      uploadUrl,
      headers: gcsUploadHeaders('application/json'),
      inputUri: `gs://${meta.bucket}/${object}`,
      bucket: meta.bucket,
    });
  });

  app.post(GATE_GPU_CAPTURE_RUN_PATH, async (request, reply) => {
    const parsed = RunSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid gpu capture run request' });
    const { slug, version, runId, sha256 } = parsed.data;
    if (!(await authorize(request, reply, slug, version))) return;

    const meta = await getJobMeta();
    if (!meta) return reply.status(503).send({ error: 'gpu capture bucket unavailable' });
    const budget = await checkBudget();
    if (!budget.ok) return reply.status(429).send({ error: budget.error });

    const op = (await runApi('POST', `https://run.googleapis.com/v2/${job}:run`, {
      overrides: {
        containerOverrides: [
          {
            env: [
              { name: 'SPIKE_MODE', value: 'remote' },
              { name: 'SPIKE_CONFIGS', value: 'pw-chromium:gl-egl' },
              { name: 'SPIKE_RUN_ID', value: runId },
              { name: 'CAPTURE_INPUT_URI', value: `gs://${meta.bucket}/inputs/${runId}/bundle.json` },
              { name: 'CAPTURE_INPUT_SHA256', value: sha256 },
            ],
          },
        ],
        taskCount: 1,
        timeout: '600s',
      },
    })) as { metadata?: { name?: string }; name?: string };
    const rawName = op?.metadata?.name ?? '';
    const execution = rawName.replace(/^.*\/executions\//, '');
    if (!EXEC_NAME_RE.test(execution)) {
      request.log.warn({ rawName }, 'gpu capture returned unexpected execution name');
      return reply.status(502).send({ error: 'gpu capture did not return an execution name' });
    }
    return reply.send({ execution });
  });

  app.post(GATE_GPU_CAPTURE_POLL_PATH, async (request, reply) => {
    const parsed = PollSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid gpu capture poll request' });
    const { slug, version, runId, execution } = parsed.data;
    if (!(await authorize(request, reply, slug, version))) return;

    const meta = await getJobMeta();
    if (!meta) return reply.status(503).send({ error: 'gpu capture bucket unavailable' });
    const rawExec = (await runApi('GET', `https://run.googleapis.com/v2/${job}/executions/${execution}`)) as V2Execution;
    const mapped = mapV2Execution(rawExec, execution);
    if (!mapped.completed) return reply.send({ done: false });
    if (!mapped.succeeded) return reply.send({ done: true, succeeded: false, executionBody: mapped.executionBody });

    const store = getBucketStore(meta.bucket);
    const receiptBuf = await store.readObject(`${runId}/${execution}/upload-receipt.json`);
    const receiptRaw = receiptBuf?.toString('utf8') ?? '';
    const receipt = receiptBuf ? validateUploadReceipt(receiptRaw) : null;
    if (!receipt) return reply.send({ done: true, succeeded: false, executionBody: mapped.executionBody });

    const names = Object.keys(receipt.uploaded);
    const urls = await Promise.all(names.map((name) => store.signReadUrl(`${runId}/${execution}/${name}`, URL_TTL_SECONDS)));
    const downloadUrls = Object.fromEntries(names.map((name, i) => [name, urls[i]]));
    return reply.send({ done: true, succeeded: true, executionBody: mapped.executionBody, receiptRaw, receipt, downloadUrls });
  });
}
