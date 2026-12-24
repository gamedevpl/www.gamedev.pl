// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/index.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('StudioCommandPalette', () => {
  let host: HTMLDivElement;
  let root: Root;

  const render = (isOpen: boolean) =>
    act(() =>
      root.render(
        createElement(StudioCommandPalette, {
          isOpen,
          onClose: vi.fn(),
          games: [],
          activeGameToken: null,
          coverOf: () => undefined,
          onSelectGame: vi.fn(),
          onOpenLibrary: vi.fn(),
          onOpenSettings: vi.fn(),
          onNewGame: vi.fn(),
        }),
      ),
    );

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  it('takes focus as it opens, before any timer, and gives it back on close', () => {
    const opener = document.createElement('button');
    host.before(opener);
    opener.focus();

    render(true);
    expect(document.activeElement).toBe(document.querySelector('.studio-cmd-input'));

    render(false);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
