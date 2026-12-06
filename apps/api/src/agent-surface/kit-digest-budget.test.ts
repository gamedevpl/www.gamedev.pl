import { describe, expect, it, vi } from 'vitest';
import { createGcsKitDigestLoader } from './kit-digest.js';

describe('Creator Kit digest byte ceiling', () => {
  it('accepts a 320 KiB digest and rejects one additional UTF-8 byte', async () => {
    const digest = 'é'.repeat(160 * 1024);
    const registry = Buffer.from('{"engineRef":"fixture"}');
    const readObject = vi
      .fn()
      .mockResolvedValueOnce(registry)
      .mockResolvedValueOnce(Buffer.from(digest + 'x'))
      .mockResolvedValueOnce(registry)
      .mockResolvedValueOnce(Buffer.from(digest));
    const loader = createGcsKitDigestLoader({ objectStore: { readObject } });
    expect(await loader.load()).toBeUndefined();
    expect(await loader.load()).toBe(digest);
  });
});
