// @vitest-environment jsdom

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gamePageHandle, type CatalogEntry } from './catalog.js';
import { gamePath, parsePathRoute, type AppRoute } from './core/router.js';
import { useGameTheater } from './useGameTheater.js';

function game(slug: string): CatalogEntry {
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
    orientation: 'any',
    touch: 'none',
    submittedBy: null,
  };
}

const apex = game('apex-sprint');
const karts = game('party-karts');
const entries = [apex, karts];

let theater: ReturnType<typeof useGameTheater>;
const navigated = vi.fn();
let container: HTMLDivElement;
let root: Root;

function Harness() {
  const [route, setRoute] = useState<AppRoute>(() => parsePathRoute(gamePath(gamePageHandle(apex), apex.slug)));
  theater = useGameTheater({
    route,
    catalogEntries: entries,
    catalogStatus: 'ready',
    user: null,
    navigate: (path) => {
      navigated(path);
      setRoute(parsePathRoute(path));
    },
    setIsAuthModalOpen: vi.fn(),
    setRecommendationsRefreshKey: vi.fn(),
  });
  return null;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  navigated.mockClear();
  container = document.createElement('div');
  root = createRoot(container);
  act(() => root.render(createElement(Harness)));
});

afterEach(() => act(() => root.unmount()));

describe('useGameTheater on a game page', () => {
  it("plays the page's own game without leaving the page", () => {
    act(() => theater.handlePlayGame(apex));
    expect(navigated).not.toHaveBeenCalled();
    expect(theater.stageContent?.game.slug).toBe('apex-sprint');
  });

  it('moves to the picked game instead of closing the theater', () => {
    act(() => theater.handlePlayGame(apex));
    act(() => theater.handlePlayGame(karts, 'post_game_next'));
    expect(navigated).toHaveBeenCalledWith('/play/party-karts');
    expect(theater.stageContent).toMatchObject({ type: 'catalog', game: { slug: 'party-karts' } });
  });
});
