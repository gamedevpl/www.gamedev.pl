import { useEffect, useState } from 'react';

// X ad conversions after consent; public ids. docs/game-landings.md.
export const X_AD_PIXELS: Readonly<Record<string, { pixel: string; event: string }>> = {
  cozycraft: { pixel: 'ricyb', event: 'tw-ricyb-robjn' },
};

const CONSENT_KEY = 'gdpl-x-ads-consent';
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

// Banner only for X ad visitors; the store works without an answer.
export function useXAdConsent(slug: string, active: boolean, pl: boolean) {
  const config = X_AD_PIXELS[slug];
  const [ad] = useState(() => (config && active ? xAdClick(window.location.search) : null));
  const [consent, setConsent] = useState(() => read(() => localStorage, CONSENT_KEY));
  const allowed = Boolean(config && ad && consent === 'yes');
  useEffect(() => {
    if (allowed && config) loadXPixel(config.pixel);
  }, [allowed, config]);
  const answer = (value: 'yes' | 'no') => {
    write(() => localStorage, CONSENT_KEY, value);
    setConsent(value);
  };
  const banner =
    config && ad && consent === null ? (
      <aside className="x-ad-consent" aria-label={pl ? 'Zgoda na pomiar reklamy' : 'Ad measurement consent'}>
        <p>
          {pl
            ? 'Ta wizyta jest z reklamy na X. Czy X może zapisać plik cookie, żeby zmierzyć skuteczność reklamy? '
            : 'You came from an ad on X. May X set a cookie to measure whether the ad works? '}
          <a href="/privacy#cookies">{pl ? 'Prywatność' : 'Privacy'}</a>
        </p>
        <button type="button" onClick={() => answer('yes')}>
          {pl ? 'Zgoda' : 'Allow'}
        </button>
        <button type="button" onClick={() => answer('no')}>
          {pl ? 'Nie, dzięki' : 'No thanks'}
        </button>
      </aside>
    ) : null;
  return {
    banner,
    storeClick(url: string) {
      if (allowed && config && isPlayStore(url)) window.twq?.('event', config.event, {});
    },
  };
}
