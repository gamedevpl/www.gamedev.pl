import { useState } from 'react';

// X ad conversions after consent; public ids. docs/game-landings.md.
export const X_AD_PIXELS: Readonly<Record<string, { pixel: string; event: string }>> = {
  cozycraft: { pixel: 'ricyb', event: 'tw-ricyb-robjn' },
};

const CLICK_KEY = 'gdpl-x-twclid';
const TWCLID = /^[A-Za-z0-9_-]{1,256}$/;

type XQueue = ((...args: unknown[]) => void) & {
  exe?: (...args: unknown[]) => void;
  queue: unknown[];
  version: string;
};
declare global {
  interface Window {
    twq?: XQueue;
  }
}

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string) {
  try {
    storage().setItem(key, value);
  } catch {
    // Private mode: the answer lasts this page only.
  }
}

// An X ad click carries twclid; the tab keeps it.
export function xAdClick(search: string): string | null {
  const id = new URLSearchParams(search).get('twclid');
  if (id && TWCLID.test(id)) {
    write(() => sessionStorage, CLICK_KEY, id);
    return id;
  }
  return read(() => sessionStorage, CLICK_KEY);
}

// The vendor snippet: a queue, then uwt.js.
export function loadXPixel(pixel: string) {
  if (window.twq) return;
  const twq = ((...args: unknown[]) => {
    if (typeof twq.exe === 'function') twq.exe(...args);
    else twq.queue.push(args);
  }) as XQueue;
  twq.version = '1.1';
  twq.queue = [];
  window.twq = twq;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://static.ads-twitter.com/uwt.js';
  document.head.append(script);
  twq('config', pixel);
}

function isPlayStore(url: string) {
  try {
    return new URL(url).hostname === 'play.google.com';
  } catch {
    return false;
  }
}

// X ad visitors choose: Play with measurement, or without.
export function useXAdMeasure(slug: string, active: boolean) {
  const config = X_AD_PIXELS[slug];
  const [ad] = useState(() => (config && active ? xAdClick(window.location.search) : null));
  return {
    offer: Boolean(config && ad),
    storeClick(url: string, measure: boolean) {
      if (!measure || !config || !ad || !isPlayStore(url)) return;
      loadXPixel(config.pixel);
      window.twq?.('event', config.event, {});
    },
  };
}
