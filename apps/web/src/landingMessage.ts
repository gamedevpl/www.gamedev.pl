import {
  GAME_LANDING_NONCE_KEY,
  gameLandingPortOffer,
  parseGameLandingMessage,
  type GameLandingMessage,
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

export function withLandingNonce(src: string, nonce: string): string {
  return `${src}#${GAME_LANDING_NONCE_KEY}=${nonce}`;
}
