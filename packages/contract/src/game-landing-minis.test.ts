import { describe, expect, it } from 'vitest';
import { gameLandingMiniAllowed, parseGameLandingMessage } from './game-landing.js';

describe('game landing TikTok Minis', () => {
  it('opens only pinned Minis of the same game', () => {
    const source = 'gamedev-landing';
    const mini = 'https://www.tiktok.com/minis/4p99Ncw9Mmj';
    expect(parseGameLandingMessage({ source, type: 'open', url: mini })).toEqual({ source, type: 'open', url: mini });
    for (const url of [
      'https://www.tiktok.com/minis/4p99Ncw9Mmj?x=1',
      'https://www.tiktok.com/minis/4p99Ncw9Mmj#a',
      'https://www.tiktok.com/@gamedev',
      'https://tiktok.com/minis/4p99Ncw9Mmj',
      'http://www.tiktok.com/minis/4p99Ncw9Mmj',
    ]) {
      expect(parseGameLandingMessage({ source, type: 'open', url })).toBeNull();
    }
    expect(gameLandingMiniAllowed('neon-grand-prix', mini)).toBe(true);
    expect(gameLandingMiniAllowed('neon-grand-prix', 'https://www.tiktok.com/minis/lz8jE5gqEmj')).toBe(true);
    expect(gameLandingMiniAllowed('neon-grand-prix', 'https://www.tiktok.com/minis/aaaaaaaaaaa')).toBe(false);
    expect(gameLandingMiniAllowed('knights', mini)).toBe(false);
    expect(gameLandingMiniAllowed('cozycraft', 'https://www.tiktok.com/minis/y332Sg20Nmj')).toBe(true);
    expect(gameLandingMiniAllowed('cozycraft', 'https://www.tiktok.com/minis/to8gTQNvLmj')).toBe(true);
    expect(gameLandingMiniAllowed('cozycraft', mini)).toBe(false);
  });
});
