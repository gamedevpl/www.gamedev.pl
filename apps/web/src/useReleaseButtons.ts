import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { ALL_RELEASE_STORES, type ReleaseChoice, type ReleaseStore } from '@gamedevpl/contract';

interface Options {
  port: RefObject<MessagePort | null>;
  slug: string;
  markets?: ReleaseStore[] | undefined;
  signedIn: boolean;
  active: boolean;
  alertStore: ReleaseChoice | null;
}

const guestKey = (slug: string, store: ReleaseStore) => 'gamedev:release:' + slug + ':' + store;

// A tab hint cannot authorize a subscription or cancellation.
function guestChoice(slug: string, store: ReleaseStore, saved?: boolean) {
  try {
    const key = guestKey(slug, store);
    if (saved === false) sessionStorage.removeItem(key);
    if (saved === true) sessionStorage.setItem(key, '1');
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function useReleaseButtons({ port, slug, signedIn, active, alertStore, markets }: Options) {
  const confirmed = useRef<Partial<Record<ReleaseStore, boolean>>>({});
  useEffect(() => {
    if (!active) return;
    if (!markets?.length) return;
    const send = (choices: unknown[]) => {
      const saved = Object.fromEntries(markets.map((market) => [market, choices.includes(market)]));
      port.current?.postMessage({ type: 'release-state', saved: { ...saved, ...confirmed.current } });
    };
    if (!signedIn) {
      send(markets.filter((market) => guestChoice(slug, market)));
      return;
    }
    for (const market of markets) guestChoice(slug, market, false);
    const ctrl = new AbortController();
    const base = import.meta.env.VITE_API_BASE_URL ?? '';
    void fetch(base + '/api/me/games/' + encodeURIComponent(slug) + '/release-alerts', {
      credentials: 'include',
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { saved?: unknown };
        if (!ctrl.signal.aborted && Array.isArray(data.saved)) send(data.saved);
      })
      .catch(() => {
        // A failed lookup must leave the dialog usable.
      });
    return () => ctrl.abort();
  }, [port, slug, signedIn, active, markets]);

  return useCallback(
    (saved: boolean, stores: readonly string[] = []) => {
      if (!active || !alertStore) return;
      const choices: Array<[ReleaseStore, boolean]> =
        alertStore === ALL_RELEASE_STORES
          ? (markets ?? []).map((market) => [market, stores.includes(market)])
          : [[alertStore, saved]];
      for (const [market, choice] of choices) {
        confirmed.current[market] = choice;
        if (!signedIn) guestChoice(slug, market, choice);
      }
      port.current?.postMessage({ type: 'release-state', saved: Object.fromEntries(choices) });
    },
    [port, slug, signedIn, active, alertStore, markets],
  );
}
