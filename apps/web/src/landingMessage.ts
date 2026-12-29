import {
  releaseMarkets,
  RELEASE_STORES,
  storeProductUrl,
  type StoreUrls,
  type ReleaseStore,
  GAME_LANDING_NONCE_KEY,
  gameLandingPortOffer,
  parseGameLandingMessage,
  type GameLandingMessage,
  type GameLandingStatus,
} from '@gamedevpl/contract';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

// The port a fresh landing load offers, else null.
export function messageFromLandingFrame(
  event: MessageEvent,
  frame: HTMLIFrameElement | null,
  navigatedAway: boolean,
  nonce: string,
): MessagePort | null {
  if (event.origin !== 'null' || navigatedAway) return null;
  if (!frame?.contentWindow || event.source !== frame.contentWindow) return null;
  return gameLandingPortOffer(event.data, event.ports, nonce);
}

// Safari forwards a tap over window messages, not over a port.
export function landingTapMessage(
  event: MessageEvent,
  frame: HTMLIFrameElement | null,
  navigatedAway: boolean,
  nonce: string,
): Extract<GameLandingMessage, { type: 'open' | 'release-alert' }> | null {
  if (event.origin !== 'null' || navigatedAway) return null;
  if (!frame?.contentWindow || event.source !== frame.contentWindow) return null;
  const message = parseGameLandingMessage(event.data);
  if (message?.type !== 'open' && message?.type !== 'release-alert') return null;
  return (event.data as { nonce?: unknown }).nonce === nonce ? message : null;
}

// A command on the bound port, or null.
export function landingPortMessage(data: unknown): GameLandingMessage | null {
  return parseGameLandingMessage(data);
}

export function newLandingNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_');
}

let openedIn: string | undefined;

// `?lang=ja` holds until the visitor switches the site language.
export function landingLang(language: string, search = typeof window === 'undefined' ? '' : window.location.search) {
  openedIn ??= language;
  const asked = new URLSearchParams(search).get('lang')?.toLowerCase();
  if (asked && language === openedIn && /^[a-z]{2}(?:-[a-z]{2,4})?$/.test(asked)) return asked;
  return language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function gameLandingSrc(slug: string, version: string, language: string): string {
  const lang = landingLang(language);
  return `${API_BASE}/api/games/${encodeURIComponent(slug)}/landing?v=${encodeURIComponent(version)}&lang=${lang}`;
}

// Member preview of a build's landing; `latest` picks the newest one.
export function gameLandingPreviewSrc(slug: string, version: string, language: string): string {
  const lang = landingLang(language);
  const query = `version=${encodeURIComponent(version)}&lang=${lang}`;
  return `${API_BASE}/api/games/${encodeURIComponent(slug)}/landing/preview?${query}`;
}

export function withLandingNonce(src: string, nonce: string): string {
  return `${src}#${GAME_LANDING_NONCE_KEY}=${nonce}`;
}

// Members only: allowlist, what visitors see, newest build with a landing.
export async function fetchLandingStatus(slug: string): Promise<GameLandingStatus> {
  const response = await fetch(`${API_BASE}/api/games/${encodeURIComponent(slug)}/landing/status`, {
    credentials: 'include',
  });
  if (!response.ok) throw new Error(`landing status ${response.status}`);
  return (await response.json()) as GameLandingStatus;
}

export function normalizeLanding(value: unknown):
  | {
      version: string;
      favicon?: string;
      storeUrls?: StoreUrls;
      wishlistUrls?: StoreUrls;
      markets?: ReleaseStore[];
      awaitingRelease?: ReleaseStore[];
    }
  | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const {
    version,
    favicon,
    storeUrls: raw,
    wishlistUrls,
    markets,
    awaitingRelease,
  } = value as {
    version?: unknown;
    favicon?: unknown;
    storeUrls?: Record<string, unknown>;
    wishlistUrls?: Record<string, unknown>;
    markets?: unknown;
    awaitingRelease?: unknown;
  };
  const valid = (hash: unknown): hash is string => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
  if (!valid(version)) return undefined;
  const storeUrls: StoreUrls = {},
    wishlist: StoreUrls = {};
  for (const market of Object.keys(RELEASE_STORES) as ReleaseStore[]) {
    const url = storeProductUrl(market, raw?.[market]);
    if (url) storeUrls[market] = url;
    const link = storeProductUrl(market, wishlistUrls?.[market]);
    if (!url && link) wishlist[market] = link;
  }
  return {
    version,
    ...(Array.isArray(awaitingRelease)
      ? { awaitingRelease: releaseMarkets.filter((x) => storeUrls[x] && awaitingRelease.includes(x)) }
      : {}),
    ...(Array.isArray(markets) ? { markets: releaseMarkets.filter((x) => markets.includes(x)) } : {}),
    ...(Object.keys(wishlist).length ? { wishlistUrls: wishlist } : {}),
    ...(valid(favicon) && { favicon }),
    ...(Object.keys(storeUrls).length && { storeUrls }),
  };
}
