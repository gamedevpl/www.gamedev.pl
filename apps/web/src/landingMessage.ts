import { parseGameLandingMessage, type GameLandingMessage } from '@gamedevpl/contract';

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
