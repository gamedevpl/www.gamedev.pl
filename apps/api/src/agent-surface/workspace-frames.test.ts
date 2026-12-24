import { describe, expect, it } from 'vitest';
import type { GamesStore } from '../delivery/games-store.js';
import { fileMapLine, frameKickoffLines, loadLastFrames } from './workspace-frames.js';

const metadata = JSON.stringify({ captures: { opening: { file: 'opening.png' }, play: { file: 'play.png' } } });

function store(files: Record<string, string>, jobId = 4) {
  return {
    getManifest: async () => ({ jobId }),
    getDerivedArtifact: async (_slug: string, _version: string, name: string) =>
      name in files ? Buffer.from(files[name]!) : null,
  } as unknown as GamesStore;
}

const record = { jobId: 4, slug: 'rocks', previewVersion: 'v2' };

describe('mounted gate frames', () => {
  it('mounts the frames the gate stored and skips a missing one', async () => {
    const frames = await loadLastFrames(store({ 'media/metadata.json': metadata, 'media/play.png': 'P' }), record);
    expect(frames.map((frame) => [frame.name, frame.type])).toEqual([['last-play.png', 'image/png']]);
    expect(frameKickoffLines('/mnt', ['last-play.png']).join()).toContain('`/mnt/last-play.png`');
  });

  it('mounts nothing without a delivery, or for another build’s version', async () => {
    const files = { 'media/metadata.json': metadata, 'media/play.png': 'P' };
    expect(await loadLastFrames(store(files), { jobId: 4, slug: 'rocks' })).toEqual([]);
    expect(await loadLastFrames(store(files, 5), record)).toEqual([]);
    expect(frameKickoffLines('/mnt', [])).toEqual([]);
  });

  it('lists code files with their lengths', () => {
    const line = fileMapLine([
      { path: 'game/art.ts', content: 'a\nb\nc' },
      { path: 'GAME.json', content: '{}' },
    ]);
    expect(line).toContain('game/art.ts 3.');
    expect(line).not.toContain('GAME.json');
  });
});
