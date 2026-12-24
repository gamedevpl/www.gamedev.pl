import { describe, expect, it } from 'vitest';
import type { StudioGame } from '../../studioApi.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { isStatusWorking, mergeShelf, withLiveStatus } from './useShelfFreshness.js';

const game = (token: string, over: Partial<StudioGame> = {}): StudioGame => ({
  token,
  slug: token,
  title: token,
  createdAt: '2026-12-24T10:00:00Z',
  lastKnownStatus: 'in_review',
  ...over,
});
const status = (over: Partial<SubmissionStatus>): SubmissionStatus => ({ status: 'building', ...over });
const pending = { version: 'v7', createdAt: '2026-12-24T22:58:00Z', mode: 'preview', verdict: 'pending' } as const;

describe('shelf freshness', () => {
  it('marks the open game as worked on once its round starts', () => {
    const games = [game('kickoff'), game('soccer')];
    const next = withLiveStatus(games, 'kickoff', status({}));
    expect(next[0]).toMatchObject({ lastKnownStatus: 'building', working: true });
    expect(next[1]).toBe(games[1]);
    expect(withLiveStatus(next, 'kickoff', status({}))).toBe(next);
  });

  it.each(['published', 'abandoned'] as const)('clears the work once the open game is %s', (end) => {
    const games = [game('kickoff', { lastKnownStatus: 'publishing', working: true })];
    const [row] = withLiveStatus(games, 'kickoff', status({ status: end }));
    expect(row!.lastKnownStatus).toBe(end);
    expect(row!.working).toBeUndefined();
    const snapshot = deriveStudioPublishSnapshot({ game: row!, status: status({ status: end }), mode: 'build' });
    expect(snapshot.kind).toBe(end === 'published' ? 'published' : 'empty');
  });

  it('counts a delivery waiting for its check as work, also after the agent left', () => {
    expect(isStatusWorking(status({ stall: 'ended', recentBuilds: [pending] }))).toBe(true);
    expect(isStatusWorking(status({ stall: 'ended', recentBuilds: [{ ...pending, verdict: 'green' }] }))).toBe(false);
    expect(isStatusWorking(status({ stall: 'awaiting_input' }))).toBe(false);
    expect(isStatusWorking(status({ status: 'in_review', canSeal: true }))).toBe(false);
  });

  it('takes newer rows, but never swaps the open game', () => {
    const open = game('t1', { slug: 'kickoff' });
    const merged = mergeShelf(
      [open, game('soccer', { working: true }), game('older')],
      [game('t2', { slug: 'kickoff' }), game('soccer')],
      't1',
    );
    expect(merged.map((row) => row.token)).toEqual(['soccer', 't1', 'older']);
    expect(merged[0]!.working).toBeUndefined();
    expect(merged[1]).toBe(open);
  });
});
