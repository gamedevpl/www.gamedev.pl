import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { GameLoadScreen } from './GameLoadScreen.js';
import { PixelIcon } from './PixelIcon.js';
import { PublishedGameFrame } from './PublishedGameFrame.js';
import { useGamePlayer } from './gamePlayer.js';
import { useGameSaveBridge } from './gameSave.js';
import { usePlayerChromeIdle } from './usePlayerChromeIdle.js';
import { usePublishedGameFetch } from './usePublishedGameFetch.js';
import { redeemDraftPlayCode, takeDraftPlayCode } from './draftPlayLink.js';
import { playHandoffHref, recordEmbedStep } from './visitTelemetry.js';
import './EmbeddedPlayView.css';

const EMBED_UTM = '?utm_source=embed&utm_medium=iframe';

function wantsCoverMode(search: string): boolean {
  const value = new URLSearchParams(search).get('cover');
  return value === '1' || value === 'true';
}

type EmbeddedPlayProps = { slug: string; onTitle?: (title: string) => void };

// Account-free external iframe player at /embed/:slug, sandboxed via PublishedGameFrame.
export function EmbeddedPlayView(props: EmbeddedPlayProps) {
  // An app play link redeems its code before the first game read.
  const [code] = useState(takeDraftPlayCode);
  const [ready, setReady] = useState(code === null);
  useEffect(() => {
    if (code) void redeemDraftPlayCode(code, props.slug).then(() => setReady(true));
  }, [code, props.slug]);
  if (!ready) {
    return (
      <main className="embed-player embed-player--state">
        <GameLoadScreen progress={{ loaded: 0, total: null }} />
      </main>
    );
  }
  return <EmbeddedPlayer {...props} />;
}

function EmbeddedPlayer({ slug, onTitle }: EmbeddedPlayProps) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const [started, setStarted] = useState(() => !wantsCoverMode(window.location.search));
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const canFullscreen = Boolean(document.fullscreenEnabled);
  const startedRecordedRef = useRef(false);

  const { game, progress, error } = usePublishedGameFetch(slug);
  const playHref = playHandoffHref(slug, EMBED_UTM);

  useEffect(() => {
    recordEmbedStep('shown');
  }, [slug]);

  useEffect(() => {
    setStarted(!wantsCoverMode(window.location.search));
    startedRecordedRef.current = false;
  }, [slug]);

  useEffect(() => {
    if (game?.title) onTitle?.(game.title);
  }, [game?.title, onTitle]);

  useEffect(() => {
    if (!started || !game || startedRecordedRef.current) return;
    startedRecordedRef.current = true;
    recordEmbedStep('play_started');
  }, [started, game]);

  useEffect(() => {
    document.body.classList.add('player-open');
    return () => document.body.classList.remove('player-open');
  }, []);

  useLayoutEffect(() => {
    setFullscreen(Boolean(document.fullscreenElement));
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      setTimeout(() => frameRef.current?.contentWindow?.focus(), 100);
      return;
    }
    const stage = stageRef.current;
    if (!stage?.requestFullscreen) return;
    recordEmbedStep('fullscreen');
    void stage.requestFullscreen().then(
      () => setFullscreen(Boolean(document.fullscreenElement)),
      () => undefined,
    );
    setTimeout(() => frameRef.current?.contentWindow?.focus(), 100);
  }, []);

  const liveActive = started && game !== null && !error;
  // Fades like the /play bar, freeing the game's corner controls.
  const hud = usePlayerChromeIdle();
  const { idle: hudIdle, reveal: revealHud } = hud;
  const soundRef = useRef<HTMLButtonElement | null>(null);
  const focusHudRef = useRef(false);
  // A keyboard reveal lands on the first control; the door itself unmounts.
  const onReveal = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      focusHudRef.current = event.detail === 0;
      revealHud();
    },
    [revealHud],
  );
  useEffect(() => {
    if (hudIdle || !focusHudRef.current) return;
    focusHudRef.current = false;
    soundRef.current?.focus();
  }, [hudIdle]);
  useGameSaveBridge(frameRef, liveActive ? slug : undefined);
  const { muted, toggleSound } = useGamePlayer(
    frameRef,
    liveActive,
    undefined,
    undefined,
    hud.noteActivity,
    hud.noteEnd,
    undefined,
    undefined,
    { can: canFullscreen, active: fullscreen, toggle: toggleFullscreen },
  );

  if (error) {
    return (
      <main className="embed-player embed-player--state">
        <div className="embed-player__card" role="alert">
          <div className="embed-player__brand">
            <span>gamedev</span>
            <span className="embed-player__brand-tld">.pl</span>
          </div>
          <p className="embed-player__msg">{t('embed.unavailable')}</p>
          <a
            className="primary-btn embed-player__cta"
            href={playHref}
            target="_blank"
            rel="noopener"
            onClick={() => recordEmbedStep('open_on_site')}
          >
            {t('embed.playOnSite')}
          </a>
        </div>
      </main>
    );
  }

  if (!game) {
    return (
      <main className="embed-player embed-player--state">
        <GameLoadScreen progress={progress} />
      </main>
    );
  }

  if (!started) {
    return (
      <main className="embed-player embed-player--state">
        <div className="embed-player__card">
          <div className="embed-player__brand">
            <span>gamedev</span>
            <span className="embed-player__brand-tld">.pl</span>
          </div>
          <h1 className="embed-player__title">{game.title}</h1>
          <button type="button" className="primary-btn embed-player__cta" onClick={() => setStarted(true)}>
            <PixelIcon name="play" size={14} /> {t('embed.playNow', { title: game.title })}
          </button>
          <a
            className="embed-player__site-link"
            href={playHref}
            target="_blank"
            rel="noopener"
            onClick={() => recordEmbedStep('open_on_site')}
          >
            {t('embed.playOnSite')} ↗
          </a>
        </div>
      </main>
    );
  }

  return (
    <main ref={stageRef} className="embed-player">
      <div className="embed-player__stage">
        <PublishedGameFrame
          slug={slug}
          loadedGame={game}
          title={game.title}
          frameRef={frameRef}
          embed
          via="embed"
          active
        />
      </div>
      {hudIdle && (
        <button
          type="button"
          className="embed-player__reveal"
          aria-label={t('player.showControls')}
          title={t('player.showControls')}
          onClick={onReveal}
        >
          <PixelIcon name="chevronDown" size={13} />
        </button>
      )}
      <div
        className={`embed-player__hud${hudIdle ? ' is-idle' : ''}`}
        role="toolbar"
        aria-label={game.title}
        aria-hidden={hudIdle}
        {...hud.focusProps}
      >
        <button
          ref={soundRef}
          type="button"
          className="embed-player__icon-btn"
          onClick={toggleSound}
          aria-label={muted ? t('embed.unmute') : t('embed.mute')}
          title={muted ? t('embed.unmute') : t('embed.mute')}
          aria-pressed={muted}
        >
          <PixelIcon name={muted ? 'mute' : 'sound'} size={14} />
        </button>
        {canFullscreen && (
          <button
            type="button"
            className="embed-player__icon-btn"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? t('embed.exitFullscreen') : t('embed.fullscreen')}
            title={fullscreen ? t('embed.exitFullscreen') : t('embed.fullscreen')}
            aria-pressed={fullscreen}
          >
            <PixelIcon name={fullscreen ? 'collapse' : 'expand'} size={14} />
          </button>
        )}
        <a
          className="embed-player__badge"
          href={playHref}
          target="_blank"
          rel="noopener"
          aria-label={t('embed.playOnSite')}
          title={t('embed.playOnSite')}
          onClick={() => recordEmbedStep('open_on_site')}
        >
          <span>gamedev</span>
          <span className="embed-player__brand-tld">.pl</span>
          <span aria-hidden="true"> ↗</span>
        </a>
      </div>
    </main>
  );
}
