import { describe, expect, it, vi } from 'vitest';
import { createGcsGamesStore } from './games-store.js';
import { describeTransportError, retryStorageRequest } from './storage-read-retry.js';

describe('describeTransportError', () => {
  it('surfaces nested undici error.cause code and message', () => {
    const cause = Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
    const err = new TypeError('fetch failed', { cause });
    expect(describeTransportError(err)).toBe('fetch failed (UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error)');
  });

  it('handles circular cause chains without looping', () => {
    const err: Error & { cause?: unknown } = new Error('socket closed');
    err.cause = err;
    expect(describeTransportError(err)).toBe('socket closed');
  });
});

describe('retryStorageRequest', () => {
  it('retries thrown transport errors and succeeds on a later attempt', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const response = await retryStorageRequest(
      'games store read of manifest.json',
      async () => {
        calls += 1;
        if (calls < 3) {
          throw new TypeError('fetch failed', {
            cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }),
          });
        }
        return new Response('{"ok":true}', { status: 200 });
      },
      { sleep: async (ms) => void sleeps.push(ms), random: () => 0 },
    );

    expect(response.status).toBe(200);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([500, 1000]);
  });

  it('retries 408, 429, and 5xx responses while honoring Retry-After', async () => {
    const sleeps: number[] = [];
    const statuses = [408, 429, 503, 200];
    let index = 0;
    const response = await retryStorageRequest(
      'games store read',
      async () => {
        const status = statuses[index++]!;
        return new Response('body', {
          status,
          headers: status === 429 ? { 'retry-after': '2' } : undefined,
        });
      },
      { sleep: async (ms) => void sleeps.push(ms), random: () => 0 },
    );

    expect(response.status).toBe(200);
    expect(sleeps).toEqual([500, 2000, 2000]);
  });

  it('does not retry non-retryable 404 or AbortError', async () => {
    const notFoundCalls = vi.fn(async () => new Response('', { status: 404 }));
    const res = await retryStorageRequest('read', notFoundCalls, { sleep: async () => {} });
    expect(res.status).toBe(404);
    expect(notFoundCalls).toHaveBeenCalledTimes(1);

    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const abortCalls = vi.fn(async () => {
      throw abort;
    });
    await expect(retryStorageRequest('read', abortCalls, { sleep: async () => {} })).rejects.toThrow(
      'read failed: aborted',
    );
    expect(abortCalls).toHaveBeenCalledTimes(1);
  });

  it('includes error.cause details when retries are exhausted', async () => {
    const cause = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
    await expect(
      retryStorageRequest(
        'games store read of manifest.json',
        async () => {
          throw new TypeError('fetch failed', { cause });
        },
        { maxRetries: 2, sleep: async () => {} },
      ),
    ).rejects.toThrow('games store read of manifest.json failed: fetch failed (ECONNRESET: read ECONNRESET)');
  });
});

describe('createGcsGamesStore read retry', () => {
  it('recovers getManifest from a transient fetch failure', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new TypeError('fetch failed', {
          cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }),
        });
      }
      return new Response(
        JSON.stringify({
          slug: 'demo',
          version: 'v1',
          jobId: 1,
          createdAt: '2026-12-06T11:00:00.000Z',
          sourceFiles: ['game.ts'],
        }),
        { status: 200, headers: { 'x-goog-generation': '1' } },
      );
    });

    const store = createGcsGamesStore({
      bucket: 'b',
      fetchImpl,
      getAccessToken: async () => 'tok',
      readRetry: { sleep: async () => {}, random: () => 0 },
    });

    const manifest = await store.getManifest('demo', 'v1');
    expect(manifest?.slug).toBe('demo');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
