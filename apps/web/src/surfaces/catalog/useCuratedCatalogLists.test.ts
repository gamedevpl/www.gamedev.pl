import { describe, expect, it } from 'vitest';
import type { CatalogEntry } from '../../catalog.js';
import { pickHeroPools } from './useCuratedCatalogLists.js';

function game(
  slug: string,
  touch: CatalogEntry['touch'],
  orientation: CatalogEntry['orientation'] = 'any',
): CatalogEntry {
  return {
    slug,
    title: slug,
    genre: 'Arcade',
    controls: 'Arrows',
    status: 'published',
    media: null,
    multiplayer: null,
    saves: null,
    world: null,
    sensing: null,
    editor: null,
    orientation,
    touch,
    submittedBy: null,
  };
}

const keyboard = game('keyboard', 'none');
const landscape = game('landscape', 'gamekit', 'landscape');
const portrait = game('portrait', 'gamekit');
const slugs = (entries: CatalogEntry[]) => entries.map((entry) => entry.slug);

describe('pickHeroPools', () => {
  it('leaves desktop pools untouched', () => {
    const flagships = [keyboard, portrait];
    expect(pickHeroPools(flagships, flagships, false)).toEqual({ daily: flagships, flagships, order: flagships });
  });

  it('rotates only portrait-ready touch flagships on touch devices', () => {
    const pools = pickHeroPools([keyboard, landscape, portrait], [], true);
    expect(slugs(pools.daily)).toEqual(['portrait']);
    expect(slugs(pools.flagships)).toEqual(['portrait', 'landscape', 'keyboard']);
  });

  it('accepts a landscape touch flagship before a keyboard one', () => {
    expect(slugs(pickHeroPools([keyboard, landscape], [portrait], true).daily)).toEqual(['landscape']);
  });

  it('borrows a touch game from the catalog when no flagship has touch', () => {
    expect(slugs(pickHeroPools([keyboard], [keyboard, landscape, portrait], true).daily)).toEqual(['portrait']);
  });

  it('keeps the flagship when nothing in the catalog has touch', () => {
    expect(slugs(pickHeroPools([keyboard], [keyboard], true).daily)).toEqual(['keyboard']);
  });
});
