import { describe, expect, it } from 'vitest';
import { createGcsGamesStore, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, validateSourceUpload } from './games-store.js';

const MINIMAL_GAME = [
  { path: 'SPEC.md', content: '# Test\n' },
  {
    path: 'GAME.json',
    content: JSON.stringify({
      title: { en: 'Test', pl: 'Test' },
      howToPlay: { goal: { en: 'Win', pl: 'Wygraj' }, hint: { en: 'Play', pl: 'Graj' } },
      engine: { modules: ['input', 'drawing'] },
    }),
  },
  { path: 'game.ts', content: 'export const ok = true;\n' },
];

function stagingGcs() {
  const objects = new Map<string, Buffer>();
  const generations = new Map<string, number>();
  return (async (url: string | URL, init: RequestInit = {}) => {
    const href = String(url);
    if (init.method === 'POST') {
      const parsed = new URL(href);
      const name = decodeURIComponent(parsed.searchParams.get('name') ?? '');
      const current = generations.get(name) ?? 0;
      if (parsed.searchParams.has('ifGenerationMatch')) {
        const ifMatch = Number(parsed.searchParams.get('ifGenerationMatch'));
        if (ifMatch !== current) return new Response('Precondition Failed', { status: 412 });
      }
      objects.set(name, Buffer.from(init.body as Uint8Array));
      generations.set(name, current + 1);
      return new Response('{}', { status: 200 });
    }
    if (init.method === 'DELETE') return new Response(null, { status: 200 });
    const name = decodeURIComponent(href.split('/o/')[1].split('?')[0]);
    const body = objects.get(name);
    if (!body) return new Response('', { status: 404 });
    return new Response(new Uint8Array(body), {
      status: 200,
      headers: { 'x-goog-generation': String(generations.get(name) ?? 1) },
    });
  }) as typeof fetch;
}

describe('staged source limits', () => {
  it('counts tombstones toward the staged file limit', async () => {
    const store = createGcsGamesStore({
      bucket: 'b',
      getAccessToken: async () => 'token',
      fetchImpl: stagingGcs(),
    });

    for (let index = 0; index < MAX_UPLOAD_FILES; index++) {
      await store.deleteStagedSourceFile({
        slug: 'g',
        jobId: 7,
        roundGeneration: 1,
        path: `game/deleted-${index}.ts`,
      });
    }

    await expect(
      store.deleteStagedSourceFile({
        slug: 'g',
        jobId: 7,
        roundGeneration: 1,
        path: 'game/one-too-many.ts',
      }),
    ).rejects.toThrow(`too many staged files: ${MAX_UPLOAD_FILES + 1} > ${MAX_UPLOAD_FILES}`);

    const listed = await store.listStagedSources({ slug: 'g', jobId: 7, roundGeneration: 1 });
    expect(listed.files).toHaveLength(MAX_UPLOAD_FILES);
  });

  it('gives winter-command a 10 MiB staging and upload budget while keeping others at 5 MiB', async () => {
    const store = createGcsGamesStore({
      bucket: 'b',
      getAccessToken: async () => 'token',
      fetchImpl: stagingGcs(),
    });
    const tenMiB = 10 * 1024 * 1024;
    const emptyWc = await store.listStagedSources({ slug: 'winter-command', jobId: 1, roundGeneration: 1 });
    const emptyOther = await store.listStagedSources({ slug: 'other-game', jobId: 1, roundGeneration: 1 });
    expect(emptyWc.maxBytes).toBe(tenMiB);
    expect(emptyOther.maxBytes).toBe(MAX_UPLOAD_BYTES);

    const landing = 'a'.repeat(3_500_000);
    const chunk = 'b'.repeat(900_000);
    for (const [path, content] of [
      ['LANDING.html', landing],
      ['game/a.ts', chunk],
      ['game/b.ts', chunk],
      ['game/c.ts', chunk],
    ] as const) {
      const staged = await store.putStagedSourceFile({
        slug: 'winter-command',
        jobId: 2,
        roundGeneration: 1,
        path,
        content,
      });
      expect(staged.maxBytes).toBe(tenMiB);
    }

    for (const path of ['game/d.ts', 'game/e.ts', 'game/f.ts', 'game/g.ts']) {
      await store.putStagedSourceFile({ slug: 'winter-command', jobId: 2, roundGeneration: 1, path, content: chunk });
    }
    await expect(
      store.putStagedSourceFile({
        slug: 'winter-command',
        jobId: 2,
        roundGeneration: 1,
        path: 'game/h.ts',
        content: chunk,
      }),
    ).rejects.toThrow(`staged upload too large: over ${tenMiB} bytes`);

    await store.putStagedSourceFile({
      slug: 'other-game',
      jobId: 3,
      roundGeneration: 1,
      path: 'LANDING.html',
      content: landing,
    });
    await store.putStagedSourceFile({
      slug: 'other-game',
      jobId: 3,
      roundGeneration: 1,
      path: 'game/a.ts',
      content: chunk,
    });
    await expect(
      store.putStagedSourceFile({
        slug: 'other-game',
        jobId: 3,
        roundGeneration: 1,
        path: 'game/b.ts',
        content: chunk,
      }),
    ).rejects.toThrow(`staged upload too large: over ${MAX_UPLOAD_BYTES} bytes`);

    const sixMiB = [
      ...MINIMAL_GAME,
      { path: 'LANDING.html', content: 'x'.repeat(3_500_000) },
      { path: 'style.css', content: 'y'.repeat(2_800_000) },
    ];
    expect(validateSourceUpload(sixMiB, 'preview', false, false, undefined, 'winter-command')).toHaveLength(5);
    expect(() => validateSourceUpload(sixMiB, 'preview', false, false, undefined, 'other-game')).toThrow(
      `upload too large: over ${MAX_UPLOAD_BYTES} bytes`,
    );
    const overTenMiB = [...sixMiB, { path: 'sim.ts', content: 'z'.repeat(4_500_000) }];
    expect(() => validateSourceUpload(overTenMiB, 'preview', false, false, undefined, 'winter-command')).toThrow(
      `upload too large: over ${tenMiB} bytes`,
    );

    const stored = await store.putCandidateSources({
      slug: 'winter-command',
      jobId: 2,
      roundGeneration: 1,
      files: sixMiB,
      mode: 'preview',
      backend: 'codex',
      engineRef: 'test',
    });
    expect(stored.manifest.slug).toBe('winter-command');
    await expect(
      store.putCandidateSources({
        slug: 'other-game',
        jobId: 3,
        roundGeneration: 1,
        files: sixMiB,
        mode: 'preview',
        backend: 'codex',
        engineRef: 'test',
      }),
    ).rejects.toThrow(`upload too large: over ${MAX_UPLOAD_BYTES} bytes`);
  });
});
