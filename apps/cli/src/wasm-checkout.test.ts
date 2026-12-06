import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localGameFiles, writeGameFiles } from './checkout.js';

describe('WASM raw binary handling in games/<slug> checkouts', () => {
  it('writes raw WASM bytes to disk and encodes them as base64 when scanning', () => {
    const dest = mkdtempSync(join(tmpdir(), 'gdpl-wasm-co-'));
    try {
      const raw = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0xff, 0x80]);
      const b64 = raw.toString('base64');
      writeGameFiles(dest, 'neon-grand-prix', [
        { path: 'game.ts', content: 'export {};\n' },
        { path: 'wasm/flight.wasm', content: b64 },
      ]);
      const onDisk = readFileSync(join(dest, 'games', 'neon-grand-prix', 'wasm', 'flight.wasm'));
      expect(onDisk.equals(raw)).toBe(true);
      const scanned = localGameFiles(dest, 'neon-grand-prix');
      expect(scanned.find((f) => f.path === 'wasm/flight.wasm')?.content).toBe(b64);
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  });
});
