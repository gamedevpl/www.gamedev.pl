import { parseGameLandingMessage, type GameLandingMessage } from '@gamedevpl/contract';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

// Landing message or null; refused after the frame navigates itself.
export function messageFromLandingFrame(
  event: MessageEvent,
  frame: HTMLIFrameElement | null,
  navigatedAway: boolean,
): GameLandingMessage | null {
  if (event.origin !== 'null' || navigatedAway) return null;
  if (!frame?.contentWindow || event.source !== frame.contentWindow) return null;
  return parseGameLandingMessage(event.data);
}

export function gameLandingSrc(slug: string, version: string, language: string): string {
  const lang = language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
  return `${API_BASE}/api/games/${encodeURIComponent(slug)}/landing?v=${encodeURIComponent(version)}&lang=${lang}`;
}
