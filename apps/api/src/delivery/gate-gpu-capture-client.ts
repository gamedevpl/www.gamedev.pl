import {
  GATE_GPU_CAPTURE_POLL_PATH,
  GATE_GPU_CAPTURE_PREPARE_PATH,
  GATE_GPU_CAPTURE_RUN_PATH,
  type ValidatedReceipt,
} from './gate-gpu-capture-routes.js';
import { retryStorageRequest, type StorageRetryOptions } from './storage-read-retry.js';
import { retryStorageWrite } from './storage-write-retry.js';

export class GpuCaptureHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GpuCaptureHttpError';
  }
}

export interface GpuPrepareResponse {
  uploadUrl: string;
  headers: Record<string, string>;
  inputUri: string;
  bucket: string;
}

export type GpuPollResponse =
  | { done: false }
  | { done: true; succeeded: false; executionBody: Record<string, unknown> }
  | {
      done: true;
      succeeded: true;
      executionBody: Record<string, unknown>;
      receiptRaw: string;
      receipt: ValidatedReceipt;
      downloadUrls: Record<string, string>;
    };

export interface GateGpuCaptureClient {
  prepare(input: {
    slug: string;
    version: string;
    runId: string;
    sha256: string;
    interpreterHash?: string;
  }): Promise<GpuPrepareResponse>;
  uploadBundle(uploadUrl: string, headers: Record<string, string>, body: Buffer): Promise<void>;
  run(input: { slug: string; version: string; runId: string; sha256: string }): Promise<{ execution: string }>;
  poll(input: { slug: string; version: string; runId: string; execution: string }): Promise<GpuPollResponse>;
  downloadArtifact(url: string): Promise<Buffer>;
}

export function createGateGpuCaptureClient(options: {
  verdictUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  retry?: StorageRetryOptions;
}): GateGpuCaptureClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const prepareUrl = new URL(GATE_GPU_CAPTURE_PREPARE_PATH, options.verdictUrl).toString();
  const runUrl = new URL(GATE_GPU_CAPTURE_RUN_PATH, options.verdictUrl).toString();
  const pollUrl = new URL(GATE_GPU_CAPTURE_POLL_PATH, options.verdictUrl).toString();

  const postJson = async <T>(label: string, url: string, body: unknown): Promise<T> => {
    const response = await retryStorageRequest(
      label,
      () =>
        fetchImpl(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      options.retry,
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new GpuCaptureHttpError(response.status, `${label} ${response.status}: ${detail.slice(0, 200)}`);
    }
    return (await response.json()) as T;
  };

  return {
    prepare: (input) => postJson<GpuPrepareResponse>('gpu capture prepare', prepareUrl, input),
    async uploadBundle(uploadUrl, headers, body) {
      const response = await retryStorageWrite(() =>
        fetchImpl(uploadUrl, { method: 'PUT', headers, body: new Uint8Array(body) }),
      );
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new GpuCaptureHttpError(response.status, `gpu bundle upload ${response.status}: ${detail.slice(0, 200)}`);
      }
    },
    run: (input) => postJson<{ execution: string }>('gpu capture run', runUrl, input),
    poll: (input) => postJson<GpuPollResponse>('gpu capture poll', pollUrl, input),
    async downloadArtifact(url) {
      const response = await retryStorageRequest('gpu artifact download', () => fetchImpl(url), options.retry);
      if (!response.ok) {
        throw new GpuCaptureHttpError(response.status, `gpu artifact download ${response.status}`);
      }
      return Buffer.from(await response.arrayBuffer());
    },
  };
}
