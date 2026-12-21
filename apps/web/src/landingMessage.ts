import {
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

export function gameLandingSrc(slug: string, version: string, language: string): string {
  const lang = language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
  return `${API_BASE}/api/games/${encodeURIComponent(slug)}/landing?v=${encodeURIComponent(version)}&lang=${lang}`;
}

// Member preview of a build's landing; `latest` picks the newest one.
export function gameLandingPreviewSrc(slug: string, version: string, language: string): string {
  const lang = language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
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

export function normalizeLanding(
  value: unknown,
): { version: string; favicon?: string; storeUrls?: StoreUrls } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const {
    version,
    favicon,
    storeUrls: raw,
  } = value as { version?: unknown; favicon?: unknown; storeUrls?: Record<string, unknown> };
  const valid = (hash: unknown): hash is string => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
  if (!valid(version)) return undefined;
  const storeUrls: StoreUrls = {};
  for (const market of Object.keys(RELEASE_STORES) as ReleaseStore[]) {
    const url = storeProductUrl(market, raw?.[market]);
    if (url) storeUrls[market] = url;
  }
  return { version, ...(valid(favicon) && { favicon }), ...(Object.keys(storeUrls).length && { storeUrls }) };
}
