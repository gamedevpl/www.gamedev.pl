import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseReusableCaptureMetadata, seedCachedCaptureMedia } from './gate-capture-cache.js';
import { runGate } from './gate-runner.js';
import type { GamesStore, VersionManifest } from './games-store.js';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function makeMeta(overrides: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      formatVersion: 1,
      sourceHash: HASH_A,
      browser: { errors: 0 },
      video: { file: 'gameplay.mp4' },
      captures: {
        opening: { file: 'opening.png' },
        action: { file: 'action.png' },
      },
      ...overrides,
    }),
  );
}

function makeManifest(version: string, deliveryMode?: 'preview' | 'publish'): VersionManifest {
  return {
    slug: 'comet-courier',
    version,
    createdAt: '2026-12-29T10:00:00Z',
    jobId: 1_000_001,
    engineRef: 'abc123',
    sourceFiles: ['SPEC.md', 'game.ts'],
    ...(deliveryMode ? { deliveryMode } : {}),
  };
}

function stubStore(files: Record<string, Buffer>, versions: VersionManifest[] = []) {
  const getDerivedArtifact = vi.fn(async (_slug: string, version: string, name: string) => {
    return files[`${version}/${name}`] ?? null;
  });
  const listVersions = vi.fn(async () => versions);
  const store = {
    getManifest: async () => makeManifest('v2'),
    getSourceFile: async (_slug: string, _version: string, filePath: string) => `contents of ${filePath}`,
    putDerivedArtifact: vi.fn(async () => undefined),
    getDerivedArtifact,
    listVersions,
    getKitRegistry: async () => null,
  } as unknown as GamesStore;
  return { store, getDerivedArtifact, listVersions };
}

const tempDirs: string[] = [];

async function makeHarness(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'gate-cache-'));
  tempDirs.push(dir);
  return dir;
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('parseReusableCaptureMetadata', () => {
  it('accepts valid full metadata with captures and video', () => {
    expect(parseReusableCaptureMetadata(makeMeta())).toEqual({
      sourceHash: HASH_A,
      requiredFiles: ['opening.png', 'action.png', 'gameplay.mp4'],
    });
  });

  it('rejects preview stills metadata without video', () => {
    const raw = makeMeta({ stills: true, video: undefined });
    expect(parseReusableCaptureMetadata(raw)).toBeNull();
  });

  it.each([
    ['invalid json', Buffer.from('{bad')],
    ['wrong formatVersion', makeMeta({ formatVersion: 2 })],
    ['bad sourceHash', makeMeta({ sourceHash: 'not-a-hash' })],
    ['browser errors', makeMeta({ browser: { errors: 1 } })],
    ['empty captures', makeMeta({ captures: {} })],
    ['unsafe png traversal', makeMeta({ captures: { bad: { file: '../x.png' } } })],
    ['unsafe mp4 slash', makeMeta({ video: { file: 'a/b.mp4' } })],
    ['wrong png extension', makeMeta({ captures: { bad: { file: 'shot.jpg' } } })],
    ['wrong mp4 extension', makeMeta({ video: { file: 'clip.webm' } })],
  ])('rejects %s', (_label, raw) => {
    expect(parseReusableCaptureMetadata(raw)).toBeNull();
  });
});

describe('seedCachedCaptureMedia', () => {
  it('seeds media from prior non-preview version and skips preview versions', async () => {
    const harness = await makeHarness();
    const meta = makeMeta();
    const { store, getDerivedArtifact } = stubStore(
      {
        'v1/media/metadata.json': meta,
        'v1/media/opening.png': Buffer.from('png-1'),
        'v1/media/action.png': Buffer.from('png-2'),
        'v1/media/gameplay.mp4': Buffer.from('mp4-1'),
        'v1/media/objects.png': Buffer.from('obj-1'),
      },
      [makeManifest('v2-prev', 'preview'), makeManifest('v1', 'publish')],
    );
    const run = vi.fn(async () => ({ code: 0, output: `noise\n${HASH_A}\n` }));
    const afterMaterialize = vi.fn(async () => undefined);
    const log = vi.fn();

    const result = await seedCachedCaptureMedia({
      store,
      run,
      afterMaterialize,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
      log,
    });

    expect(result).toEqual({ hit: true, reusedVersion: 'v1', sourceHash: HASH_A, files: 5 });
    expect(getDerivedArtifact).not.toHaveBeenCalledWith('comet-courier', 'v2-prev', 'media/metadata.json');
    const mediaDir = path.join(harness, 'games/comet-courier/media');
    expect(await readFile(path.join(mediaDir, 'metadata.json'))).toEqual(meta);
    expect(await readFile(path.join(mediaDir, 'opening.png'), 'utf8')).toBe('png-1');
    expect(await readFile(path.join(mediaDir, 'action.png'), 'utf8')).toBe('png-2');
    expect(await readFile(path.join(mediaDir, 'gameplay.mp4'), 'utf8')).toBe('mp4-1');
    expect(await readFile(path.join(mediaDir, 'objects.png'), 'utf8')).toBe('obj-1');
    expect(afterMaterialize).toHaveBeenCalledWith(mediaDir);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('capture cache hit'));
  });

  it('prefers the current version before older versions', async () => {
    const harness = await makeHarness();
    const { store } = stubStore(
      {
        'v2/media/metadata.json': makeMeta(),
        'v2/media/opening.png': Buffer.from('cur-open'),
        'v2/media/action.png': Buffer.from('cur-act'),
        'v2/media/gameplay.mp4': Buffer.from('cur-mp4'),
        'v1/media/metadata.json': makeMeta(),
        'v1/media/opening.png': Buffer.from('old-open'),
        'v1/media/action.png': Buffer.from('old-act'),
        'v1/media/gameplay.mp4': Buffer.from('old-mp4'),
      },
      [makeManifest('v2'), makeManifest('v1')],
    );
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));

    const result = await seedCachedCaptureMedia({
      store,
      run,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
    });

    expect(result).toEqual({ hit: true, reusedVersion: 'v2', sourceHash: HASH_A, files: 4 });
    expect(await readFile(path.join(harness, 'games/comet-courier/media/opening.png'), 'utf8')).toBe('cur-open');
  });

  it('skips creating mediaDir when hash differs', async () => {
    const harness = await makeHarness();
    const { store } = stubStore({ 'v1/media/metadata.json': makeMeta() }, [makeManifest('v1')]);
    const run = vi.fn(async () => ({ code: 0, output: HASH_B }));
    const log = vi.fn();

    const result = await seedCachedCaptureMedia({
      store,
      run,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
      log,
    });

    expect(result).toEqual({ hit: false, reason: 'hash-mismatch' });
    expect(await exists(path.join(harness, 'games/comet-courier/media'))).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('capture cache miss'));
  });

  it('does not invoke node when no candidate has valid metadata', async () => {
    const harness = await makeHarness();
    const { store } = stubStore({}, [makeManifest('v1')]);
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));

    const result = await seedCachedCaptureMedia({
      store,
      run,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
    });

    expect(result).toEqual({ hit: false, reason: 'no-candidates' });
    expect(run).not.toHaveBeenCalled();
  });

  it('fails open without touching disk when a required asset is empty or missing', async () => {
    const harness = await makeHarness();
    const { store } = stubStore(
      {
        'v1/media/metadata.json': makeMeta(),
        'v1/media/opening.png': Buffer.from('png-1'),
        'v1/media/action.png': Buffer.alloc(0),
        'v1/media/gameplay.mp4': Buffer.from('mp4-1'),
      },
      [makeManifest('v1')],
    );
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));

    const result = await seedCachedCaptureMedia({
      store,
      run,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
    });

    expect(result).toEqual({ hit: false, reason: 'artifact-missing' });
    expect(await exists(path.join(harness, 'games/comet-courier/media'))).toBe(false);
  });

  it('fails open when captureSourceHash fails or listVersions throws', async () => {
    const harness = await makeHarness();
    const { store } = stubStore({ 'v1/media/metadata.json': makeMeta() }, [makeManifest('v1')]);
    const failingRun = vi.fn(async () => ({ code: 1, output: 'boom' }));

    expect(
      await seedCachedCaptureMedia({
        store,
        run: failingRun,
        slug: 'comet-courier',
        version: 'v2',
        harness,
        mediaRelPath: 'games/comet-courier/media',
      }),
    ).toEqual({ hit: false, reason: 'hash-failed' });

    const { store: throwingStore } = stubStore({ 'v2/media/metadata.json': makeMeta() });
    (throwingStore as unknown as { listVersions: () => Promise<never> }).listVersions = async () => {
      throw new Error('gcs down');
    };
    const res = await seedCachedCaptureMedia({
      store: throwingStore,
      run: failingRun,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
    });
    expect(res).toEqual({ hit: false, reason: 'hash-failed' });
  });

  it('removes mediaDir when afterMaterialize throws', async () => {
    const harness = await makeHarness();
    const { store } = stubStore(
      {
        'v1/media/metadata.json': makeMeta(),
        'v1/media/opening.png': Buffer.from('png-1'),
        'v1/media/action.png': Buffer.from('png-2'),
        'v1/media/gameplay.mp4': Buffer.from('mp4-1'),
      },
      [makeManifest('v1')],
    );
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));
    const afterMaterialize = vi.fn(async () => {
      throw new Error('chown failed');
    });

    const result = await seedCachedCaptureMedia({
      store,
      run,
      afterMaterialize,
      slug: 'comet-courier',
      version: 'v2',
      harness,
      mediaRelPath: 'games/comet-courier/media',
    });

    expect(result).toEqual({ hit: false, reason: 'write-failed' });
    expect(await exists(path.join(harness, 'games/comet-courier/media'))).toBe(false);
  });
});

describe('runGate capture cache integration', () => {
  it('seeds cached media before check:game executes', async () => {
    const harness = await makeHarness();
    const { store } = stubStore(
      {
        'v1/media/metadata.json': makeMeta(),
        'v1/media/opening.png': Buffer.from('png-1'),
        'v1/media/action.png': Buffer.from('png-2'),
        'v1/media/gameplay.mp4': Buffer.from('mp4-1'),
      },
      [makeManifest('v1')],
    );
    let sawCachedMedia = false;
    const run = vi.fn(async (command: string, args: string[]) => {
      if (command === 'node') return { code: 0, output: HASH_A };
      if (command === 'npm' && args.includes('check:game')) {
        sawCachedMedia = await exists(path.join(harness, 'games/comet-courier/media/gameplay.mp4'));
      }
      return { code: 0, output: 'ok' };
    });

    const outcome = await runGate('comet-courier', 'v2', {
      store,
      prepareHarness: async () => harness,
      run,
      assembleBundle: async () => '<!doctype html>ok',
    });

    expect(outcome.green).toBe(true);
    expect(sawCachedMedia).toBe(true);
  });

  it('skips cache seeding on preview runs', async () => {
    const harness = await makeHarness();
    const { store, listVersions } = stubStore({ 'v1/media/metadata.json': makeMeta() }, [makeManifest('v1')]);
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));

    await runGate(
      'comet-courier',
      'v2',
      {
        store,
        prepareHarness: async () => harness,
        run,
        assembleBundle: async () => '<!doctype html>ok',
      },
      { preview: true },
    );

    expect(listVersions).not.toHaveBeenCalled();
  });

  it('skips cache seeding when GATE_CAPTURE_CACHE=0', async () => {
    vi.stubEnv('GATE_CAPTURE_CACHE', '0');
    const harness = await makeHarness();
    const { store, listVersions } = stubStore({ 'v1/media/metadata.json': makeMeta() }, [makeManifest('v1')]);
    const run = vi.fn(async () => ({ code: 0, output: HASH_A }));

    await runGate('comet-courier', 'v2', {
      store,
      prepareHarness: async () => harness,
      run,
      assembleBundle: async () => '<!doctype html>ok',
    });

    expect(listVersions).not.toHaveBeenCalled();
  });
});
