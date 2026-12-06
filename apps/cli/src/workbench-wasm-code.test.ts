import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCodeFile, saveCodeFile } from './workbench-code-files.js';
import { readCodeIndex } from './workbench-code-index.js';

const HEADER = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

describe('CLI workbench WASM code files', () => {
  it('indexes, reads as base64, and saves validated raw WASM bytes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gdpl-wb-wasm-'));
    try {
      const wasmDir = join(root, 'games', 'neon-grand-prix', 'wasm');
      mkdirSync(wasmDir, { recursive: true });
      const v1 = Buffer.concat([HEADER, Buffer.from([0x00, 0x02, 0x01, 0x61])]);
      writeFileSync(join(wasmDir, 'flight.wasm'), v1);

      const checkout = { root, slug: 'neon-grand-prix' };
      const index = await readCodeIndex(checkout);
      const entry = index.files.find((f) => f.path === 'games/neon-grand-prix/wasm/flight.wasm');
      expect(entry).toBeDefined();
      expect(entry?.readOnly).toBe(false);

      const loaded = readCodeFile(checkout, 'games/neon-grand-prix/wasm/flight.wasm');
      expect(loaded.content).toBe(v1.toString('base64'));

      const v2 = Buffer.concat([HEADER, Buffer.from([0x00, 0x02, 0x01, 0x62])]);
      const saved = await saveCodeFile(
        checkout,
        {
          projectId: index.projectId,
          path: loaded.path,
          version: loaded.version,
          content: v2.toString('base64'),
        },
        () => true,
      );
      expect(saved.status).toBe('saved');
      expect(readFileSync(join(wasmDir, 'flight.wasm')).equals(v2)).toBe(true);

      await expect(
        saveCodeFile(
          checkout,
          {
            projectId: index.projectId,
            path: loaded.path,
            version: saved.status === 'saved' ? saved.file.version : '',
            content: Buffer.from('not-wasm').toString('base64'),
          },
          () => true,
        ),
      ).rejects.toThrow('Invalid WebAssembly binary');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
