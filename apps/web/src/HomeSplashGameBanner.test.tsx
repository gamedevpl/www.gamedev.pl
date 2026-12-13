// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeSplashGameBanner } from './HomeSplashGameBanner.js';
import i18n from './i18n/index.js';

describe('HomeSplashGameBanner', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('links to /play/<slug> and opens via SPA callback on left click', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    const onOpen = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(HomeSplashGameBanner, { slug: 'bawidev', onOpen }));
    });

    const link = container.querySelector<HTMLAnchorElement>('.home-plaything-banner__link');
    expect(link?.getAttribute('href')).toBe('/play/bawidev');
    expect(link?.textContent).toContain('Bawidev');
    expect(link?.textContent).toContain('Wejdź do doliny');

    await act(async () => {
      link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(onOpen).toHaveBeenCalledWith('/play/bawidev');

    await act(async () => root.unmount());
  });

  it('keeps native link behavior on modifier click', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    const onOpen = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(HomeSplashGameBanner, { slug: 'bawidev', onOpen }));
    });

    const link = container.querySelector<HTMLAnchorElement>('.home-plaything-banner__link');
    expect(link?.textContent).toContain('Visit the valley');

    await act(async () => {
      link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }));
    });
    expect(onOpen).not.toHaveBeenCalled();

    await act(async () => root.unmount());
  });
});
