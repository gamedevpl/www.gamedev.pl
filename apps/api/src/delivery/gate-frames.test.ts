import type { RecentBuild } from '@gamedevpl/contract';
import { describe, expect, it, vi } from 'vitest';
import { createBuildFrames } from './gate-frames.js';

const metadata = { captures: { opening: { file: 'opening.png' }, goal: { file: 'goal.png' } } };
const found = async () => Buffer.from(JSON.stringify(metadata));

function build(version: string, partial: Partial<RecentBuild> = {}): RecentBuild {
  return { version, createdAt: '2026-12-24T08:00:00Z', mode: 'preview', verdict: 'green', jobId: 1, ...partial };
}

describe('createBuildFrames', () => {
  it('gives each checked version its own frame and reads it once', async () => {
    const getDerivedArtifact = vi.fn(found);
    const withFrames = createBuildFrames({ getDerivedArtifact }, () => 0);
    const builds = [build('v2'), build('v1', { jobId: 7 })];
    const framed = await withFrames('soccer', builds);
    expect(framed.map((entry) => entry.frame?.ref)).toEqual(['v2/goal.png', 'v1/goal.png']);
    await withFrames('soccer', builds);
    expect(getDerivedArtifact).toHaveBeenCalledTimes(2);
  });

  it('skips versions still in the check and those of no known round', async () => {
    const getDerivedArtifact = vi.fn(found);
    const builds = [build('v2', { verdict: 'pending' }), build('v1', { jobId: undefined })];
    expect(await createBuildFrames({ getDerivedArtifact }, () => 0)('soccer', builds)).toEqual(builds);
    expect(getDerivedArtifact).not.toHaveBeenCalled();
  });

  it('asks again for a missing frame after a while, and right after a failure', async () => {
    let time = 0;
    const getDerivedArtifact = vi.fn(async (): Promise<Buffer | null> => null);
    const withFrames = createBuildFrames({ getDerivedArtifact }, () => time);
    getDerivedArtifact.mockRejectedValueOnce(new Error('down'));
    expect(await withFrames('soccer', [build('v1')])).toEqual([build('v1')]);
    await withFrames('soccer', [build('v1')]);
    await withFrames('soccer', [build('v1')]);
    expect(getDerivedArtifact).toHaveBeenCalledTimes(2);
    time = 5 * 60_000;
    getDerivedArtifact.mockImplementation(found);
    expect((await withFrames('soccer', [build('v1')]))[0]!.frame?.ref).toBe('v1/goal.png');
  });
});
