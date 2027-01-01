import { describe, expect, it } from 'vitest';
import { canonicalPath, embedPath, gamePath, parsePathRoute, playPath } from './router.js';

describe('public game slugs', () => {
  it('parses the public slug to the stored one', () => {
    expect(parsePathRoute('/play/sunny-transport')).toEqual({ view: 'play', slug: 'transport-tycoon-remake' });
    expect(parsePathRoute('/games/sunny-transport')).toEqual({
      view: 'game',
      handle: 'games',
      slug: 'transport-tycoon-remake',
    });
  });

  it('writes the public slug', () => {
    expect(playPath('transport-tycoon-remake')).toBe('/play/sunny-transport');
    expect(gamePath('games', 'transport-tycoon-remake')).toBe('/games/sunny-transport');
    expect(embedPath('transport-tycoon-remake')).toBe('/embed/sunny-transport');
  });

  it('moves the stored slug address to the public one', () => {
    expect(canonicalPath('/play/transport-tycoon-remake')).toBe('/play/sunny-transport');
    expect(canonicalPath('/games/transport-tycoon-remake')).toBe('/games/sunny-transport');
    expect(canonicalPath('/games/sunny-transport')).toBeNull();
    expect(canonicalPath('/play/sunny-transport')).toBeNull();
  });
});
