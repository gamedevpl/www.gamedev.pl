// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRoute } from './core/router.js';
import { useCatalogData } from './useCatalogData.js';

let root: Root;

function Harness({ view }: { view: AppRoute['view'] }) {
  useCatalogData({
    user: null,
    privateBeta: false,
    authLoading: false,
    publicPlayAllowed: false,
    routeView: view,
    setRecommendationsRefreshKey: vi.fn(),
    setMyGamesRefreshKey: vi.fn(),
  });
  return null;
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('[]')),
  );
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('useCatalogData', () => {
  it('loads the catalog for a game page opened directly', async () => {
    await act(async () => root.render(createElement(Harness, { view: 'game' })));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('loads the catalog in Studio, where public games take their covers from', async () => {
    await act(async () => root.render(createElement(Harness, { view: 'studio' })));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('skips the catalog on views that never show it', async () => {
    await act(async () => root.render(createElement(Harness, { view: 'connect' })));
    expect(fetch).not.toHaveBeenCalled();
  });
});
