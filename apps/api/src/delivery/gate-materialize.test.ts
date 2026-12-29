import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { materializeCandidate } from './gate-materialize.js';
import type { GamesStore, VersionManifest } from './games-store.js';

describe('untrusted editor materialization', () => {
  it('refuses historical executable editors before reading or writing source', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'editor-boundary-'));
    const getSourceFile = vi.fn(async () => "this.constructor.constructor('return process')().env");
    const store = { getSourceFile } as unknown as GamesStore;
    const manifest = { slug: 'test', version: 'v1', sourceFiles: ['game.ts', 'EDITOR.ts'] } as VersionManifest;
    try {
      await expect(materializeCandidate(store, manifest, directory)).rejects.toThrow(/EDITOR.ts is refused/);
      expect(getSourceFile).not.toHaveBeenCalled();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('marks JSON-only candidates as untrusted without changing data', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'editor-boundary-'));
    const store = { getSourceFile: async () => '{"version":2}' } as unknown as GamesStore;
    const manifest = {
      slug: 'test',
      version: 'v1',
      sourceFiles: ['EDITOR.json', 'EDITOR.content.json'],
    } as VersionManifest;
    try {
      await materializeCandidate(store, manifest, directory);
      expect(await readFile(path.join(directory, '.untrusted-delivery'), 'utf8')).toBe('');
      expect(await readFile(path.join(directory, 'EDITOR.json'), 'utf8')).toBe('{"version":2}');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('preserves delivered tests and marks them as untrusted', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'test-delivery-'));
    const content = "import test from 'node:test';\nthrow new Error('must not run');\n";
    const store = { getSourceFile: async () => content } as unknown as GamesStore;
    const manifest = {
      slug: 'test',
      version: 'v1',
      sourceFiles: ['game/audit.test.ts', 'tests/nested/model.spec.ts'],
    } as VersionManifest;
    try {
      await materializeCandidate(store, manifest, directory);
      expect(await readFile(path.join(directory, '.untrusted-delivery'), 'utf8')).toBe('');
      for (const file of manifest.sourceFiles) {
        expect(await readFile(path.join(directory, file), 'utf8')).toBe(content);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('fetches candidate source files concurrently with exact contents', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'parallel-materialize-'));
    const files = Array.from({ length: 10 }, (_, i) => `game/file-${i}.ts`);
    let inFlight = 0;
    let maxInFlight = 0;
    const getSourceFile = vi.fn(async (_slug: string, _version: string, file: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 15));
      inFlight -= 1;
      return `// ${file}`;
    });
    const store = { getSourceFile } as unknown as GamesStore;
    const manifest = { slug: 'test', version: 'v1', sourceFiles: files } as VersionManifest;
    try {
      await materializeCandidate(store, manifest, directory);
      expect(maxInFlight).toBeGreaterThan(1);
      for (const file of files) {
        expect(await readFile(path.join(directory, file), 'utf8')).toBe(`// ${file}`);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('rejects when any candidate source file is missing', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'missing-materialize-'));
    const store = {
      getSourceFile: async (_slug: string, _version: string, file: string) =>
        file === 'game/missing.ts' ? null : 'ok',
    } as unknown as GamesStore;
    const manifest = {
      slug: 'test',
      version: 'v1',
      sourceFiles: ['game/a.ts', 'game/missing.ts', 'game/b.ts'],
    } as VersionManifest;
    try {
      await expect(materializeCandidate(store, manifest, directory)).rejects.toThrow(
        /version v1 claims game\/missing\.ts, which is not stored/,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
