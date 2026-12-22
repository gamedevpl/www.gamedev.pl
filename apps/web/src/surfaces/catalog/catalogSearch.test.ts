import { describe, expect, it } from 'vitest';
import type { CatalogEntry } from '../../catalog.js';
import { searchCatalogEntries } from './catalogSearch.js';

function game(overrides: Partial<CatalogEntry> & { slug: string; title: string; genre: string }): CatalogEntry {
  return {
    controls: 'Arrow keys',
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
    ...overrides,
  };
}

describe('searchCatalogEntries', () => {
  const entries = [
    game({
      slug: 'biplane-skirmish',
      title: 'Biplane Skirmish',
      genre: 'Flight combat',
      tagline: { en: 'WW1 dogfights' },
    }),
    game({ slug: 'apex-sprint', title: 'Apex Sprint', genre: 'Rally racing', searchKeywords: ['cars', 'drift'] }),
    game({ slug: 'mexico-86', title: 'Mexico 86', genre: 'Sports', searchKeywords: ['soccer', 'football'] }),
  ];

  it('matches by title, genre, tagline, and Polish intent synonyms', () => {
    expect(searchCatalogEntries('biplane', entries)[0]?.slug).toBe('biplane-skirmish');
    expect(searchCatalogEntries('dogfights', entries)[0]?.slug).toBe('biplane-skirmish');
    expect(searchCatalogEntries('piłka', entries)[0]?.slug).toBe('mexico-86');
    expect(searchCatalogEntries('a', entries)).toEqual([]);
  });
});
