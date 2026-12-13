// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BawidevBreach } from './BawidevBreach.js';
import i18n from './i18n/index.js';

describe('BawidevBreach', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('tears open after delay, opens /play/<slug> on click, and seals while typing', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    await i18n.changeLanguage('pl');
    const onOpen = vi.fn();

    const container = document.createElement('div');
    const input = document.createElement('input');
    document.body.appendChild(input);
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(BawidevBreach, {
          slug: 'bawidev',
          onOpen,
          initialDelayMs: 1000,
          initialSpot: 'hero-left',
        }),
      );
    });

    expect(container.querySelector('.bawidev-breach--visible')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(container.querySelector('.bawidev-breach--visible.bawidev-breach--hero-left')).not.toBeNull();

    const scene = container.querySelector<HTMLImageElement>('.bawidev-breach__scene');
    expect(scene?.getAttribute('src')).toBeTruthy();

    const trigger = container.querySelector<HTMLAnchorElement>('.bawidev-breach__trigger');
    expect(trigger?.getAttribute('href')).toBe('/play/bawidev');

    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(onOpen).toHaveBeenCalledWith('/play/bawidev');

    // Typing into an input seals the breach immediately.
    await act(async () => {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.bawidev-breach--visible')).toBeNull();

    await act(async () => root.unmount());
  });

  it('stays open while hovered or focused, swaps sprite, and avoids bottom-left when an install prompt is mounted', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    await i18n.changeLanguage('en');

    const promptBar = document.createElement('div');
    promptBar.className = 'install-prompt';
    document.body.appendChild(promptBar);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(BawidevBreach, {
          slug: 'bawidev',
          onOpen: vi.fn(),
          initialDelayMs: 500,
          initialSpot: 'bottom-left',
        }),
      );
    });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(container.querySelector('.bawidev-breach--visible')).not.toBeNull();
    expect(container.querySelector('.bawidev-breach--bottom-left')).toBeNull();

    const trigger = container.querySelector<HTMLAnchorElement>('.bawidev-breach__trigger');
    const sprite = container.querySelector<HTMLImageElement>('.bawidev-breach__sprite');
    expect(sprite?.getAttribute('src')).toBeTruthy();
    const idleSrc = sprite?.getAttribute('src');

    await act(async () => {
      trigger?.focus();
    });
    expect(container.querySelector('.bawidev-breach--engaged')).not.toBeNull();
    expect(sprite?.getAttribute('src')).not.toBe(idleSrc);

    // Even past max hide duration, hovered/focused breach waits patiently.
    await act(async () => {
      vi.advanceTimersByTime(30000);
    });
    expect(container.querySelector('.bawidev-breach--visible')).not.toBeNull();

    await act(async () => root.unmount());
  });

  it('stays sealed when paused (e.g. theater or modal open)', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(BawidevBreach, { slug: 'bawidev', paused: true, onOpen: vi.fn(), initialDelayMs: 500 }),
      );
      vi.advanceTimersByTime(5000);
    });
    expect(container.querySelector('.bawidev-breach--visible')).toBeNull();

    await act(async () => root.unmount());
  });
});
