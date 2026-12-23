// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useXAdConsent, xAdClick } from './XAdConsent.js';

const PLAY = 'https://play.google.com/store/apps/details?id=pl.gamedev.games.cozycraft';
let api: ReturnType<typeof useXAdConsent>;

function Probe({ slug, active }: { slug: string; active: boolean }) {
  api = useXAdConsent(slug, active, false);
  return api.banner;
}

function pixelScripts() {
  return document.querySelectorAll('script[src="https://static.ads-twitter.com/uwt.js"]').length;
}

describe('useXAdConsent', () => {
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

  it('asks nothing of visitors who did not come from an X ad', () => {
    mount('?utm_source=x&utm_medium=post');
    expect(host.querySelector('.x-ad-consent')).toBeNull();
    api.storeClick(PLAY);
    expect(pixelScripts()).toBe(0);
  });

  it('asks nothing on games without a pixel or in a preview', () => {
    mount('?twclid=abc', 'other-game');
    expect(host.querySelector('.x-ad-consent')).toBeNull();
    act(() => root.render(createElement(Probe, { slug: 'cozycraft', active: false })));
    expect(host.querySelector('.x-ad-consent')).toBeNull();
  });

  it('loads nothing until the visitor allows it', () => {
    mount('?twclid=abc');
    expect(host.querySelector('.x-ad-consent')).not.toBeNull();
    api.storeClick(PLAY);
    expect(pixelScripts()).toBe(0);
    expect(window.twq).toBeUndefined();
  });

  it('stays off after a refusal', () => {
    mount('?twclid=abc');
    act(() => host.querySelectorAll('button')[1]!.click());
    expect(host.querySelector('.x-ad-consent')).toBeNull();
    expect(localStorage.getItem('gdpl-x-ads-consent')).toBe('no');
    api.storeClick(PLAY);
    expect(pixelScripts()).toBe(0);
  });

  it('after consent loads the pixel and reports only Google Play clicks', () => {
    mount('?twclid=abc');
    act(() => host.querySelectorAll('button')[0]!.click());
    expect(host.querySelector('.x-ad-consent')).toBeNull();
    expect(pixelScripts()).toBe(1);
    expect(window.twq?.queue).toEqual([['config', 'ricyb']]);
    api.storeClick('https://apps.apple.com/app/id1');
    api.storeClick(PLAY);
    expect(window.twq?.queue).toEqual([
      ['config', 'ricyb'],
      ['event', 'tw-ricyb-robjn', {}],
    ]);
    // After uwt.js loads it takes calls through exe.
    const sent: unknown[][] = [];
    window.twq!.exe = (...args: unknown[]) => sent.push(args);
    api.storeClick(PLAY);
    expect(sent).toEqual([['event', 'tw-ricyb-robjn', {}]]);
    expect(window.twq?.queue).toHaveLength(2);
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
