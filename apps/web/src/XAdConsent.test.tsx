// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useXAdMeasure, xAdClick } from './XAdConsent.js';

const PLAY = 'https://play.google.com/store/apps/details?id=pl.gamedev.games.cozycraft';
let api: ReturnType<typeof useXAdMeasure>;

function Probe({ slug, active }: { slug: string; active: boolean }) {
  api = useXAdMeasure(slug, active);
  return null;
}

function pixelScripts() {
  return document.querySelectorAll('script[src="https://static.ads-twitter.com/uwt.js"]').length;
}

describe('useXAdMeasure', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    delete window.twq;
    document.head.querySelectorAll('script').forEach((script) => script.remove());
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.history.replaceState(null, '', '/');
  });

  function mount(search: string, slug = 'cozycraft', active = true) {
    window.history.replaceState(null, '', '/games/' + slug + search);
    act(() => root.render(createElement(Probe, { slug, active })));
  }

  it('offers nothing to visitors who did not come from an X ad', () => {
    mount('?utm_source=x&utm_medium=post');
    expect(api.offer).toBe(false);
    api.storeClick(PLAY, true);
    expect(pixelScripts()).toBe(0);
  });

  it('offers nothing on games without a pixel or in a preview', () => {
    mount('?twclid=abc', 'other-game');
    expect(api.offer).toBe(false);
    mount('?twclid=abc', 'cozycraft', false);
    expect(api.offer).toBe(false);
    api.storeClick(PLAY, true);
    expect(pixelScripts()).toBe(0);
  });

  it('loads nothing on the Google Play button without measurement', () => {
    mount('?twclid=abc');
    expect(api.offer).toBe(true);
    api.storeClick(PLAY, false);
    expect(pixelScripts()).toBe(0);
    expect(window.twq).toBeUndefined();
  });

  it('loads the pixel and reports the click only on the button with measurement', () => {
    mount('?twclid=abc');
    api.storeClick('https://apps.apple.com/app/id1', true);
    expect(pixelScripts()).toBe(0);
    api.storeClick(PLAY, true);
    expect(pixelScripts()).toBe(1);
    expect(window.twq?.queue).toEqual([
      ['config', 'ricyb'],
      ['event', 'tw-ricyb-robjn', {}],
    ]);
    // A later click without measurement sends nothing.
    api.storeClick(PLAY, false);
    expect(window.twq?.queue).toHaveLength(2);
    // After uwt.js loads it takes calls through exe.
    const sent: unknown[][] = [];
    window.twq!.exe = (...args: unknown[]) => sent.push(args);
    api.storeClick(PLAY, true);
    expect(sent).toEqual([['event', 'tw-ricyb-robjn', {}]]);
    expect(pixelScripts()).toBe(1);
  });
});

describe('xAdClick', () => {
  it('keeps a valid click id for the tab and ignores junk', () => {
    sessionStorage.clear();
    expect(xAdClick('?twclid=bad%20id')).toBeNull();
    expect(xAdClick('?twclid=a_b-1')).toBe('a_b-1');
    expect(xAdClick('')).toBe('a_b-1');
  });
});
