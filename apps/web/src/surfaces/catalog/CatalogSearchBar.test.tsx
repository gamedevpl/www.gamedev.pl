// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../../catalog.js';
import i18n from '../../i18n/index.js';
import { CatalogSearchBar } from './CatalogSearchBar.js';

function game(slug: string, title: string): CatalogEntry {
  return {
    slug,
    title,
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

const rally = game('apex-sprint', 'Apex Sprint');
const puzzle = game('block-cascade', 'Block Cascade');

let container: HTMLDivElement;
let root: Root;

function render(entries: CatalogEntry[]) {
  act(() => {
    root.render(
      createElement(CatalogSearchBar, {
        entries,
        onPlayGame: vi.fn(),
        onNavigate: vi.fn(),
        mobileOnly: false,
        onToggleMobile: vi.fn(),
      }),
    );
  });
}

async function search(query: string) {
  const input = container.querySelector<HTMLInputElement>('.catalog-search-input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
}

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ match: rally, score: 0.9 }))),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CatalogSearchBar semantic fallback', () => {
  it('drops a match once the active filters exclude it', async () => {
    render([rally, puzzle]);
    await search('zzqx');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Apex Sprint');

    render([puzzle]);
    expect(container.textContent).not.toContain('Apex Sprint');
  });

  it('never shows a match that was filtered out before the search', async () => {
    render([puzzle]);
    await search('zzqx');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain('Apex Sprint');
  });
});
