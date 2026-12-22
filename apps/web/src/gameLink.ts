import type { MutableRefObject } from 'react';
import { gameLink, type GameLink } from '@gamedevpl/contract';
import {
  isFileExportMessage,
  readFileExportId,
  useFrameAsk,
  type FrameAskKind,
  type FrameAskPrompt,
} from './fileExport.js';
import { recordGameLinkStep } from './visitTelemetry.js';

// Sandbox lacks allow-popups; the player opens the store themselves.

export type GameLinkRequest = GameLink & { id: number };

export function parseGameLinkMessage(raw: unknown): GameLinkRequest | null {
  if (!isFileExportMessage(raw, 'link:open')) return null;
  const id = readFileExportId(raw);
  const link = gameLink((raw as Record<string, unknown>).url);
  return id === null || !link ? null : { id, ...link };
}

const GAME_LINK: FrameAskKind<GameLinkRequest> = {
  request: 'link:open',
  pending: 'link:open-pending',
  done: 'link:opened',
  parse: parseGameLinkMessage,
  subject: ({ store }) => store,
  perform: ({ url }) => void window.open(url, '_blank', 'noopener,noreferrer'),
  record: (step) => recordGameLinkStep(step === 'accepted' ? 'opened' : step),
};

export function useGameLinkBridge(frameRef: MutableRefObject<HTMLIFrameElement | null>): FrameAskPrompt | null {
  return useFrameAsk(frameRef, GAME_LINK);
}
