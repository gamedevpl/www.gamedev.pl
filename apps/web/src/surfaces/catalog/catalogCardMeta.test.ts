import { describe, expect, it } from 'vitest';
import {
  formatLikeCount,
  formatPlayCount,
  formatSessionDuration,
  hasCommunityAuthor,
  inferInputModes,
  isMobilePlayable,
} from './catalogCardMeta.js';

describe('catalogCardMeta', () => {
  it('hides embarrassingly small play and like counts and formats real ones', () => {
    expect(formatPlayCount(undefined)).toBeNull();
    expect(formatPlayCount(19)).toBeNull();
    expect(formatPlayCount(20)).toBe('20');
    expect(formatPlayCount(1250)).toBe('1.3k');
    expect(formatPlayCount(12000)).toBe('12k');

    expect(formatLikeCount(undefined)).toBeNull();
    expect(formatLikeCount(2)).toBeNull();
    expect(formatLikeCount(3)).toBe('3');
    expect(formatLikeCount(1500)).toBe('1.5k');
  });

  it('derives session duration only when enough sessions exist', () => {
    expect(formatSessionDuration(undefined)).toBeNull();
    expect(formatSessionDuration({ slug: 'a', sessions: 4, votesUp: 0, medianPlaySeconds: 120 })).toBeNull();
    expect(formatSessionDuration({ slug: 'a', sessions: 10, votesUp: 0, medianPlaySeconds: 20 })).toBeNull();
    expect(formatSessionDuration({ slug: 'a', sessions: 10, votesUp: 0, medianPlaySeconds: 45 })).toEqual({
      key: 'underMinute',
    });
    expect(formatSessionDuration({ slug: 'a', sessions: 10, votesUp: 0, medianPlaySeconds: 130 })).toEqual({
      key: 'minutes',
      count: 2,
    });
    expect(formatSessionDuration({ slug: 'a', sessions: 10, votesUp: 0, medianPlaySeconds: 700 })).toEqual({
      key: 'tenPlus',
    });
  });

  it('detects mobile playability, input modes, and community authors', () => {
    expect(isMobilePlayable({ touch: 'gamekit', orientation: 'portrait' })).toBe(true);
    expect(isMobilePlayable({ touch: 'native', orientation: 'adaptive' })).toBe(true);
    expect(isMobilePlayable({ touch: 'gamekit', orientation: 'any' })).toBe(true);
    expect(isMobilePlayable({ touch: 'native', orientation: 'landscape' })).toBe(false);
    expect(isMobilePlayable({ touch: 'none', orientation: 'any' })).toBe(false);
    expect(isMobilePlayable({ touch: 'controllers', orientation: 'any' })).toBe(false);

    expect(inferInputModes({ controls: 'WASD to move, mouse click to shoot', touch: 'gamekit' })).toEqual([
      'keyboard',
      'mouse',
      'touch',
    ]);
    expect(inferInputModes({ controls: 'Click to place tiles', touch: 'none' })).toEqual(['keyboard', 'mouse']);
    expect(inferInputModes({ controls: 'Tap to jump', touch: 'native' })).toEqual(['touch']);

    expect(hasCommunityAuthor({ submittedBy: null })).toBe(false);
    expect(hasCommunityAuthor({ submittedBy: 'gamedev-platform' })).toBe(false);
    expect(hasCommunityAuthor({ submittedBy: 'AI' })).toBe(false);
    expect(hasCommunityAuthor({ submittedBy: 'agent' })).toBe(false);
    expect(hasCommunityAuthor({ submittedBy: 'gamedev-acceptance' })).toBe(false);
    expect(hasCommunityAuthor({ submittedBy: 'Alice' })).toBe(true);
  });
});
