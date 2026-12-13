// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BawidevRoamer } from './BawidevRoamer.js';
import i18n from './i18n/index.js';

describe('BawidevRoamer', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('peeks out after delay, opens /play/<slug> on click, and hides while typing', async () => {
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
        createElement(BawidevRoamer, {
          slug: 'bawidev',
          onOpen,
          initialDelayMs: 1000,
          initialPerch: 'prompt-rim',
        }),
      );
    });

    expect(container.querySelector('.bawidev-roamer--visible')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(container.querySelector('.bawidev-roamer--visible.bawidev-roamer--prompt-rim')).not.toBeNull();

    const trigger = container.querySelector<HTMLAnchorElement>('.bawidev-roamer__trigger');
    expect(trigger?.getAttribute('href')).toBe('/play/bawidev');

    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(onOpen).toHaveBeenCalledWith('/play/bawidev');

    // Typing into an input makes the mascot duck away immediately.
    await act(async () => {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.bawidev-roamer--visible')).toBeNull();

    await act(async () => root.unmount());
  });

  it('never retreats while hovered or focused and avoids bottom-left when an install prompt is mounted', async () => {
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
        createElement(BawidevRoamer, {
          slug: 'bawidev',
          onOpen: vi.fn(),
          initialDelayMs: 500,
          initialPerch: 'bottom-left',
        }),
      );
    });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(container.querySelector('.bawidev-roamer--visible')).not.toBeNull();
    expect(container.querySelector('.bawidev-roamer--bottom-left')).toBeNull();

    const trigger = container.querySelector<HTMLAnchorElement>('.bawidev-roamer__trigger');
    const sprite = container.querySelector<HTMLImageElement>('.bawidev-roamer__sprite');
    expect(sprite?.getAttribute('src')).toBeTruthy();
    const idleSrc = sprite?.getAttribute('src');
    await act(async () => {
      trigger?.focus();
    });
    expect(container.querySelector('.bawidev-roamer--engaged')).not.toBeNull();
    expect(sprite?.getAttribute('src')).not.toBe(idleSrc);

    // Even past max hide duration, hovered/focused visitor waits patiently.
    await act(async () => {
      vi.advanceTimersByTime(30000);
    });
    expect(container.querySelector('.bawidev-roamer--visible')).not.toBeNull();

    await act(async () => root.unmount());
  });

  it('stays hidden when paused (e.g. theater or modal open)', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(BawidevRoamer, { slug: 'bawidev', paused: true, onOpen: vi.fn(), initialDelayMs: 500 }),
      );
      vi.advanceTimersByTime(5000);
    });
    expect(container.querySelector('.bawidev-roamer--visible')).toBeNull();

    await act(async () => root.unmount());
  });
});
