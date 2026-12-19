import { createHash } from 'node:crypto';
import { GoogleAuth } from 'google-auth-library';
import { GAME_LANDING_MAX_BYTES } from '@gamedevpl/contract';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

// Under the game prefix so trash purge removes them; named by sha256.
export interface LandingStore {
  getLanding(slug: string, sha256: string): Promise<Buffer | null>;
  putLanding(slug: string, body: Buffer): Promise<{ sha256: string; bytes: number }>;
}

export function landingObjectName(slug: string, sha256: string): string {
  if (!SLUG_PATTERN.test(slug)) throw new Error(`invalid slug: ${slug}`);
  if (!SHA256_PATTERN.test(sha256)) throw new Error('invalid landing sha256');
  return `games/${slug}/landing/${sha256}.html`;
}

export function landingSha256(body: Buffer): string {
  return createHash('sha256').update(body).digest('hex');
}

// Refusal text for a document that must not be stored, else null.
export function landingUploadProblem(body: Buffer): string | null {
  if (body.length === 0) return 'landing document is empty';
  if (body.length > GAME_LANDING_MAX_BYTES) {
    return `landing document is ${body.length} bytes; the limit is ${GAME_LANDING_MAX_BYTES}`;
  }
  const head = body.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  if (!head.startsWith('<!doctype html')) return 'landing document must start with <!doctype html>';
  return null;
}

// Read once per instance, written by hand: a short retry suffices.
async function withRetry(send: () => Promise<Response>, attempts = 3): Promise<Response> {
  let response = await send();
  for (let attempt = 1; attempt < attempts && (response.status === 429 || response.status >= 500); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    response = await send();
  }
  return response;
}

export interface GcsLandingStoreOptions {
  bucket: string;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string>;
}

export function createGcsLandingStore(options: GcsLandingStoreOptions): LandingStore {
  const { bucket } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  let auth: GoogleAuth | null = null;
  const getAccessToken =
    options.getAccessToken ??
    (async () => {
      auth ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/devstorage.read_write'] });
      const token = await auth.getAccessToken();
      if (!token) throw new Error('could not obtain a Google access token for the landing store');
      return token;
    });

  return {
    async getLanding(slug, sha256) {
      const name = landingObjectName(slug, sha256);
      const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}?alt=media`;
      const response = await withRetry(async () =>
        fetchImpl(url, { headers: { authorization: `Bearer ${await getAccessToken()}` } }),
      );
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`landing read of ${name} failed: ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },

    async putLanding(slug, body) {
      const problem = landingUploadProblem(body);
      if (problem) throw new Error(problem);
      const sha256 = landingSha256(body);
      const name = landingObjectName(slug, sha256);
      const url =
        `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o` +
        `?uploadType=media&name=${encodeURIComponent(name)}`;
      const response = await withRetry(async () =>
        fetchImpl(url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${await getAccessToken()}`,
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'private, max-age=31536000, immutable',
          },
          body: new Uint8Array(body),
        }),
      );
      if (!response.ok) throw new Error(`landing write of ${name} failed: ${response.status}`);
      return { sha256, bytes: body.length };
    },
  };
}

export function createInMemoryLandingStore(): LandingStore {
  const objects = new Map<string, Buffer>();
  return {
    async getLanding(slug, sha256) {
      return objects.get(landingObjectName(slug, sha256)) ?? null;
    },
    async putLanding(slug, body) {
      const problem = landingUploadProblem(body);
      if (problem) throw new Error(problem);
      const sha256 = landingSha256(body);
      objects.set(landingObjectName(slug, sha256), Buffer.from(body));
      return { sha256, bytes: body.length };
    },
  };
}
