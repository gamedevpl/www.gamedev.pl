import { describe, expect, it } from 'vitest';
import { GAME_LANDING_MAX_BYTES } from '@gamedevpl/contract';
import { createGcsGamesStore, InvalidUploadError } from './games-store.js';
import {
  STAGE_LIMITS,
  STAGE_TEXT_MAX_FILE_BYTES,
  WASM_ASSET_MAX_BASE64_CHARS,
  WASM_ASSET_MAX_FILE_BYTES,
} from '../platform/raster-contract.js';

function fakeWasmBase64(byteLength: number): string {
  const buf = Buffer.alloc(byteLength);
  buf[0] = 0x00;
  buf[1] = 0x61;
  buf[2] = 0x73;
  buf[3] = 0x6d;
  buf[4] = 0x01;
  return buf.toString('base64');
}

function stubGcs() {
  const objects = new Map<string, Buffer>();
  const impl = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const name = url.searchParams.get('name') ?? decodeURIComponent(url.pathname.split('/o/')[1] ?? '');
    if (init.method === 'POST') {
      const body = init.body;
      objects.set(name, Buffer.isBuffer(body) ? body : Buffer.from(body as Uint8Array));
      return new Response(JSON.stringify({ generation: '1' }), { status: 200 });
    }
    const existing = objects.get(name);
    if (!existing) return new Response('not found', { status: 404 });
    if (url.searchParams.get('alt') === 'media') {
      return new Response(new Uint8Array(existing), { status: 200, headers: { 'x-goog-generation': '1' } });
    }
    return new Response(JSON.stringify({ generation: '1' }), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, objects };
}

describe('WASM staging size limits', () => {
  it('aligns WASM per-file limits with the 4 MiB contract', () => {
    expect(STAGE_LIMITS.maxFileBytes('wasm/core.wasm')).toBe(WASM_ASSET_MAX_FILE_BYTES);
    expect(STAGE_LIMITS.maxContentChars('wasm/core.wasm')).toBe(WASM_ASSET_MAX_BASE64_CHARS);
    expect(STAGE_LIMITS.maxFileBytes('game.ts')).toBe(STAGE_TEXT_MAX_FILE_BYTES);
    expect(STAGE_LIMITS.withinLimit({ path: 'wasm/core.wasm', content: 'A'.repeat(1_200_000) })).toBe(true);
    expect(STAGE_LIMITS.withinLimit({ path: 'game.ts', content: 'A'.repeat(1_000_001) })).toBe(false);
  });

  it('lets LANDING.html use the 4 MiB landing ceiling', () => {
    expect(STAGE_LIMITS.maxFileBytes('LANDING.html')).toBe(GAME_LANDING_MAX_BYTES);
    expect(STAGE_LIMITS.withinLimit({ path: 'LANDING.html', content: 'A'.repeat(2_000_000) })).toBe(true);
    expect(STAGE_LIMITS.withinLimit({ path: 'LANDING.html', content: 'A'.repeat(GAME_LANDING_MAX_BYTES + 1) })).toBe(
      false,
    );
  });

  it('stages a valid WASM binary larger than 1 MB and still caps text files at 1 MB', async () => {
    const { impl, objects } = stubGcs();
    const store = createGcsGamesStore({
      bucket: 'test-bucket',
      getAccessToken: async () => 'tok',
      fetchImpl: impl,
    });
    const rawSize = 1_200_000;
    const staged = await store.putStagedSourceFile({
      slug: 'neon-grand-prix',
      jobId: 42,
      roundGeneration: 1,
      path: 'wasm/flight.wasm',
      content: fakeWasmBase64(rawSize),
    });
    expect(staged.bytes).toBe(rawSize);
    expect(objects.get('games/neon-grand-prix/staging/42/g1/source/wasm/flight.wasm')?.byteLength).toBe(rawSize);

    await expect(
      store.putStagedSourceFile({
        slug: 'neon-grand-prix',
        jobId: 42,
        roundGeneration: 1,
        path: 'game.ts',
        content: 'x'.repeat(1_000_001),
      }),
    ).rejects.toThrow(InvalidUploadError);
  });
});
