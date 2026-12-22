// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from './catalog.js';
import i18n from './i18n/index.js';
import { TheaterUpNext } from './TheaterUpNext.js';

function game(slug: string, title: string): CatalogEntry {
  return {
    slug,
    title,
    genre: 'Arcade',
    controls: 'Arrows',
    status: 'published',
    media: { screenshots: [{ name: 'mid', file: 'mid.png' }], video: null },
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

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container.remove();
});

describe('TheaterUpNext', () => {
  it('launches next game or similar pick and supports dismiss', () => {
    const onPlayNext = vi.fn();
    const onDismiss = vi.fn();
    const games = [game('cessna-lite', 'Cessna Lite'), game('apex-sprint', 'Apex Sprint')];

    root = createRoot(container);
    act(() => {
      root!.render(createElement(TheaterUpNext, { nextGames: games, onPlayNext, onDismiss }));
    });

    const primary = container.querySelector<HTMLButtonElement>('.theater-up-next-primary');
    expect(primary?.textContent).toContain('Next: Cessna Lite');
    act(() => primary?.click());
    expect(onPlayNext).toHaveBeenCalledWith(games[0], 'post_game_next');

    const similar = container.querySelector<HTMLButtonElement>('.theater-up-next-tile');
    expect(similar?.textContent).toContain('Apex Sprint');
    act(() => similar?.click());
    expect(onPlayNext).toHaveBeenCalledWith(games[1], 'post_game_similar');

    act(() => container.querySelector<HTMLButtonElement>('.theater-up-next-dismiss')?.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
