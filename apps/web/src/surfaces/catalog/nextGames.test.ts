import { describe, expect, it } from 'vitest';
import type { CatalogEntry } from '../../catalog.js';
import { pickNextGames } from './nextGames.js';

function game(slug: string, genre: string): CatalogEntry {
  return {
    slug,
    title: slug,
    genre,
    controls: 'Arrows',
    status: 'published',
    media: null,
    multiplayer: null,
    saves: null,
    world: null,
    sensing: null,
    editor: null,
    orientation: 'any',
    touch: 'gamekit',
    submittedBy: null,
  };
}

describe('pickNextGames', () => {
  it('prioritizes unplayed similar games before played ones and falls back to fresh picks', () => {
    const entries = [
      game('biplane-skirmish', 'Flight Combat'),
      game('cessna-lite', 'Flight Simulator'),
      game('sky-baron', 'Flight Combat'),
      game('apex-sprint', 'Racing'),
      game('block-cascade', 'Puzzle'),
    ];
    const picked = pickNextGames(entries[0]!, entries, ['sky-baron'], 4);
    expect(picked.map((g) => g.slug)).toEqual(['cessna-lite', 'sky-baron', 'apex-sprint', 'block-cascade']);
  });

  it('never returns the current game', () => {
    const solo = game('only-one', 'Arcade');
    expect(pickNextGames(solo, [solo])).toEqual([]);
  });
});
