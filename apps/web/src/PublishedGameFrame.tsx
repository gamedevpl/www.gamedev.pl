import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { GameFrame } from './GameFrame.js';
import type { PlayGuide } from './firstMove.js';
import { GameLoadScreen } from './GameLoadScreen.js';
import type { CatalogOrientation, PublishedGame } from './catalog.js';
import type { GamePublisherIdentity } from '@gamedevpl/contract';
import { usePublishedGameFetch } from './usePublishedGameFetch.js';
import { PixelIcon } from './PixelIcon.js';
import { useLateImagesBridge } from './useLateImagesBridge.js';
import { useGameTelemetry } from './gamePlayer.js';
import { useDiscoveryJournal } from './discoveryJournal.js';
import { useAuth } from './AuthContext.js';
import { rememberRecentPlay } from './recentPlays.js';
import { recordGamePlayed } from './recommendationsApi.js';
import type { PlayVia } from './visitTelemetry.js';

type PublishedGameFrameProps = {
  slug: string;
  reviewVersion?: string;
  loadedGame?: PublishedGame;
  title: string;
  guide?: PlayGuide;
  agentBridge?: string | null;
  // True only while the executor answer is still in flight.
  agentBridgePending?: boolean;
  frameRef?: MutableRefObject<HTMLIFrameElement | null>;
  embed?: boolean;
  // False: never steal focus or enter tab order (e.g. live splash backdrop).
  autoFocus?: boolean;
  /** Connected controller slots, when this game was opened as a party session. */
  slots?: number;
  // Which home page surface launched this play, if it did.
  via?: PlayVia;
  // Hidden mounted frames must not accrue play time.
  active?: boolean;
  // False: defer session open / recent-play writes until a user interacts (e.g. splash backdrop).
  telemetryEnabled?: boolean;
  agentMode?: boolean;
  language?: string | null;
  onOrientation?: (orientation: CatalogOrientation | null) => void;
  // The legal publisher the loaded game declares, or null.
  onPublisher?: (publisher: GamePublisherIdentity | null) => void;
  // Whether this game is approved to draw its own menu button.
  onOwnShell?: (approved: boolean) => void;
};

/**
 * Fetches a published game's assembled document from our API and runs it in the
 * sandboxed GameFrame. Published games are served through the app (not public
 * GitHub Pages), so this works even when the games repo is private.
 */
export function PublishedGameFrame({
  slug,
  reviewVersion,
  loadedGame,
  title,
  guide,
  frameRef,
  embed,
  autoFocus,
  slots,
  via,
  active = true,
  telemetryEnabled = true,
  agentMode = false,
  agentBridge,
  agentBridgePending,
  language,
  onOrientation,
  onPublisher,
  onOwnShell,
}: PublishedGameFrameProps) {
  const { t } = useTranslation();
  const [gameTitle, setGameTitle] = useState<string>(title);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const { game, progress, error } = usePublishedGameFetch(
    slug,
    loadAttempt,
    reviewVersion,
    loadAttempt === 0 ? loadedGame : undefined,
  );
  const html = game?.html ?? null;
  const localFrameRef = useRef<HTMLIFrameElement | null>(null);
  const activeFrameRef = frameRef ?? localFrameRef;

  useLateImagesBridge(activeFrameRef, game?.late);

  // Open only when a published document is available and telemetry is enabled.
  useGameTelemetry(
    slug,
    activeFrameRef,
    html !== null && telemetryEnabled,
    slots,
    active,
    via,
    game?.artifactVersion,
    agentMode,
  );
  // Operator-enabled accounts only; a review candidate is not published play.
  const { user } = useAuth();
  const journalSince = (user as { discoveryJournalSince?: string | null } | null)?.discoveryJournalSince;
  const journalOn = Boolean(journalSince) && !user?.uid.startsWith('bot:');
  useDiscoveryJournal(
    slug,
    activeFrameRef,
    journalOn && html !== null && reviewVersion === undefined && !agentMode,
    active,
  );

  useEffect(() => {
    if (html === null || reviewVersion !== undefined || !telemetryEnabled) return;
    rememberRecentPlay(slug);
    recordGamePlayed(slug);
  }, [slug, html, reviewVersion, telemetryEnabled]);

  useEffect(() => {
    setGameTitle(title);
  }, [slug, title, loadAttempt]);

  useEffect(() => {
    if (game?.title) setGameTitle(game.title);
    onOrientation?.(game?.orientation ?? null);
    onPublisher?.(game?.publisher ?? null);
    onOwnShell?.(game?.ownShell === true);
  }, [game, onOrientation, onPublisher, onOwnShell]);

  if (error) {
    return (
      <div className="load-error" role="alert">
        <p className="error">{t('catalog.gameLoadError')}</p>
        <button type="button" className="secondary-btn" onClick={() => setLoadAttempt((n) => n + 1)}>
          <PixelIcon name="undo" size={13} /> {t('catalog.retry')}
        </button>
      </div>
    );
  }
  // The bridge answer is part of the document; mounting early navigates twice.
  if (html === null || agentBridgePending) {
    return <GameLoadScreen guide={guide} progress={progress} />;
  }
  return (
    <GameFrame
      title={gameTitle}
      html={html}
      frameRef={activeFrameRef}
      embed={embed}
      autoFocus={autoFocus}
      agentBridge={agentBridge}
      language={language}
    />
  );
}
