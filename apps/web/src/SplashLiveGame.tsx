import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { AuthModal } from './AuthModal.js';
import { PixelIcon } from './PixelIcon.js';
import { PublishedGameFrame } from './PublishedGameFrame.js';
import { useGameAuthBridge } from './gameAuth.js';
import { rememberSplashPlay } from './splashPlayResume.js';
import { useGamePlayer } from './gamePlayer.js';
import { useGameSaveBridge } from './gameSave.js';
import { usePublishedGameFetch } from './usePublishedGameFetch.js';
import './SplashLiveGame.css';

type SplashLiveGameProps = {
  slug: string;
  interactive: boolean;
  onReady: () => void;
  onUnavailable: () => void;
  onEnterPlay: () => void;
  onExitPlay: () => void;
};

// Live published game mounted full-bleed behind the closed-beta splash card.
export function SplashLiveGame({
  slug,
  interactive,
  onReady,
  onUnavailable,
  onEnterPlay,
  onExitPlay,
}: SplashLiveGameProps) {
  const { t } = useTranslation();
  const { privateBeta } = useAuth();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [frameVisible, setFrameVisible] = useState(false);
  const { game, error } = usePublishedGameFetch(slug);

  useEffect(() => {
    setFrameVisible(false);
  }, [slug]);

  useEffect(() => {
    if (interactive) {
      setHasPlayed(true);
      setFrameVisible(true);
      const frame = frameRef.current;
      frame?.focus();
      frame?.contentWindow?.focus();
      return;
    }
    frameRef.current?.blur();
  }, [interactive]);

  useEffect(() => {
    if (game) onReady();
  }, [game, onReady]);

  useEffect(() => {
    if (error) onUnavailable();
  }, [error, onUnavailable]);

  const handleAuthRequest = useCallback(() => {
    if (!privateBeta) return false;
    rememberSplashPlay(slug);
    onExitPlay();
    return true;
  }, [privateBeta, onExitPlay, slug]);
  const gameAuth = useGameAuthBridge(frameRef, {
    interactive,
    onRequestSignIn: handleAuthRequest,
  });
  const { modalOpen: gameAuthOpen, closeModal: closeGameAuth } = gameAuth;

  useEffect(() => {
    if (!interactive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (gameAuthOpen) closeGameAuth();
      else onExitPlay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [interactive, onExitPlay, gameAuthOpen, closeGameAuth]);

  useEffect(() => {
    if (!interactive) return;
    document.body.classList.add('player-open');
    return () => document.body.classList.remove('player-open');
  }, [interactive]);

  useGameSaveBridge(frameRef, game ? slug : undefined);
  const exitHandler = interactive ? onExitPlay : undefined;
  const { meta, muted, toggleSound } = useGamePlayer(
    frameRef,
    game !== null,
    exitHandler,
    undefined,
    undefined,
    undefined,
    undefined,
    exitHandler,
  );

  // Reveal the iframe after first bridge handshake so no empty canvas flashes.
  useEffect(() => {
    if (!game || frameVisible) return;
    if (meta) {
      const id = window.requestAnimationFrame(() => setFrameVisible(true));
      return () => window.cancelAnimationFrame(id);
    }
    const fallback = window.setTimeout(() => setFrameVisible(true), 900);
    return () => window.clearTimeout(fallback);
  }, [game, meta, frameVisible]);

  if (error || !game) return null;

  const backdropClasses = [
    'beta-splash__backdrop',
    frameVisible ? 'beta-splash__backdrop--visible' : '',
    interactive ? 'beta-splash__backdrop--interactive' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const scrimClasses = ['beta-splash__backdrop-scrim', frameVisible ? 'beta-splash__backdrop-scrim--visible' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <div className={backdropClasses} aria-hidden={!interactive}>
        <PublishedGameFrame
          slug={slug}
          loadedGame={game}
          title={game.title}
          frameRef={frameRef}
          embed
          autoFocus={interactive}
          via="splash"
          active={interactive}
          telemetryEnabled={hasPlayed}
        />
      </div>

      {!interactive && (
        <button
          type="button"
          className={scrimClasses}
          onClick={onEnterPlay}
          aria-label={t('betaSplash.playLive')}
          title={t('betaSplash.playLiveHint')}
        />
      )}

      {interactive && (
        <div className="beta-splash__return-bar" role="toolbar" aria-label={game.title}>
          <button
            type="button"
            className="beta-splash__return-icon"
            onClick={toggleSound}
            aria-label={muted ? t('embed.unmute') : t('embed.mute')}
            title={muted ? t('embed.unmute') : t('embed.mute')}
            aria-pressed={muted}
          >
            <PixelIcon name={muted ? 'mute' : 'sound'} size={14} />
          </button>
          <button type="button" className="beta-splash__return-btn" onClick={onExitPlay}>
            <PixelIcon name="user" size={13} />
            <span>{t('betaSplash.backToSignIn')}</span>
          </button>
        </div>
      )}

      <AuthModal
        isOpen={gameAuth.modalOpen}
        onClose={gameAuth.closeModal}
        title={t('auth.gameSignInTitle')}
        subtitle={t('auth.gameSignInSubtitle', { game: game.title })}
      />
    </>
  );
}
