import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogLinks, GamePublisherIdentity } from '@gamedevpl/contract';
import {
  gamePageHandle,
  isPlatformAuthor,
  type CatalogEntry,
  type CatalogOrientation,
  type CatalogTouch,
  type PublishedGame,
} from './catalog.js';
import { AgentPlayPanel } from './AgentPlayPanel.js';
import { agentModeRequested, isAgentModeEnabled, setAgentModeEnabled } from './agentPlay.js';
import { useAgentBridge } from './useAgentBridge.js';
import { AuthModal } from './AuthModal.js';
import { BackdropVideo } from './BackdropVideo.js';
import { GameFrame } from './GameFrame.js';
import { GameLoadScreen } from './GameLoadScreen.js';
import { HowToPlayPanel } from './HowToPlayPanel.js';
import { GameLanguageMenuItem } from './GameLanguageMenuItem.js';
import { useGameLanguage } from './useGameLanguage.js';
import { PublisherByline, PublisherMenuItem, PublisherPanel } from './PublisherPanel.js';
import { OwnShellMenuHeader } from './OwnShellMenuHeader.js';
import { useOwnShell } from './useOwnShell.js';
import { usePublisherCard } from './usePublisherCard.js';
import { PublishedGameFrame } from './PublishedGameFrame.js';
import { PixelIcon, type PixelIconName } from './PixelIcon.js';
import { resolveControlRows } from './howToPlay.js';
import { PlayerFeedbackWidget } from './PlayerFeedbackWidget.js';
import { PlayerGameReport } from './PlayerGameReport.js';
import { ProposeChangeWidget } from './ProposeChangeWidget.js';
import { ShareGameButton } from './ShareGameButton.js';
import { TheaterNextAction, TheaterUpNext } from './TheaterUpNext.js';
import { TheaterRotatePrompt } from './TheaterRotatePrompt.js';
import { VoteWidget } from './VoteWidget.js';
import { postGameHostMessage, useGamePlayer } from './gamePlayer.js';
import { gameSocialLinks } from './gameVideos.js';
import { useGameLinks } from './useGameLinks.js';
import { useGamepadSpike } from './gamepadSpike.js';
import { recordVisitEvent, type PlayVia } from './visitTelemetry.js';
import { useGameAuthBridge } from './gameAuth.js';
import { useGameSaveBridge } from './gameSave.js';
import { usePresenceBridge } from './presence.js';
import { useSensingBridge } from './sensing.js';
import { useVoiceMeterBridge } from './voiceMeter.js';
import { shortMic } from './micInput.js';
import { useWorldBridge } from './world.js';
import { useZoneBridge } from './zone.js';
import {
  useAgentViewportTrack,
  useTheaterMidWidth,
  useTheaterNarrow,
  useTheaterVisualViewport,
} from './useTheaterLayout.js';
import { useScreenWakeLock } from './useScreenWakeLock.js';
import { useTheaterFullscreen } from './useTheaterFullscreen.js';
import { useOrientationMismatch } from './useOrientationMismatch.js';
import { creatorPath, gamePath } from './core/router.js';

export type GameTheaterSource = { html: string } | { slug: string; reviewVersion?: string; loadedGame?: PublishedGame };

type GameTheaterProps = {
  title: string;
  badge?: { icon: PixelIconName; label: string };
  source: GameTheaterSource;
  onExit: () => void;
  /** The orientation the game was designed for; drives the rotate nudge. */
  orientation?: 'any' | 'portrait' | 'landscape' | 'adaptive';
  /** Extra header content shown when the bridge hasn't reported a description yet
   *  (e.g. the prompt a generated game was made from). */
  meta?: ReactNode;
  /**
   * Slug of a *published* game, which turns on the "Report game" control (DSA art. 16),
   * the vote / feedback widgets, and share. Passed explicitly rather than derived from
   * `source`, because drafts and local mocks are also slug- or html-sourced and are
   * seen by their own creator only — there is nobody to report them to, their own
   * draft is not a signal worth a vote count, and a share of a draft needs the
   * status token.
   */
  reportSlug?: string;
  /**
   * Unverified creator attribution from the catalog (`submitted_by`). null / the
   * platform sentinel read as the site itself; anything else is shown as a byline.
   */
  submittedBy?: string | null;
  /** When set, the byline links to `/:handle`. */
  creatorHandle?: string | null;
  // A declared legal publisher replaces the byline and opens its card.
  publisher?: GamePublisherIdentity | null;
  // Catalog links when known; otherwise read from the public game page.
  links?: CatalogLinks | null;
  /**
   * The game's `controls` line from the catalog. A fallback now rather than the only
   * source: the player bridge reports the game's own control list, which is localized,
   * already split into key and action, and present on a deep link where the catalog is
   * never fetched. This still covers a game whose document reports nothing.
   */
  controls?: string;
  touch?: CatalogTouch | null;
  via?: PlayVia;
  nextGames?: CatalogEntry[];
  onPlayNext?: (game: CatalogEntry, via?: PlayVia) => void;
};

// Long enough that the bar never reacts like a hover tooltip, short enough to clear
// the playfield once somebody has demonstrably started playing.
export const PLAYER_CHROME_IDLE_MS = 3200;

/**
 * The full-viewport game player ("theater"): a fixed overlay with a header bar
 * (badge, title, lifted description, sound toggle, exit) over the sandboxed game.
 * It owns the player bridge (see gamePlayer.ts) so the game's own title/description/
 * sound chrome is hidden and surfaced here instead. Callers own page scroll-locking
 * (`document.body.classList` 'player-open') and the overlay's mount lifecycle.
 */
export function GameTheater({
  title,
  badge,
  source,
  onExit,
  meta,
  orientation = 'any',
  reportSlug,
  submittedBy = null,
  creatorHandle = null,
  publisher = null,
  links,
  controls,
  touch = null,
  via,
  nextGames = [],
  onPlayNext,
}: GameTheaterProps) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const exitRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  // Agent mode; see docs/agent-play-mode.md.
  const agentModeKey = reportSlug ?? 'draft';

  const agentBridge = useAgentBridge(true);
  // The server's answer is the gate, not the URL or menu.
  const agentAvailable = typeof agentBridge === 'string';

  // Stepped time is not a play; see docs/agent-play-mode.md.
  const [agentWanted, setAgentWanted] = useState(() => agentModeRequested() || isAgentModeEnabled(agentModeKey));
  const agentOpen = agentAvailable && agentWanted;
  useEffect(() => setAgentModeEnabled(agentModeKey, agentOpen), [agentModeKey, agentOpen]);
  const tracksViewport = useAgentViewportTrack(agentOpen, stageRef);
  const [playerEngaged, setPlayerEngaged] = useState(false);
  const [barIdle, setChromeIdle] = useState(false);
  const [chromeFocused, setChromeFocused] = useState(false);
  const [chromeManuallyHidden, setChromeManuallyHidden] = useState(false);
  const [upNextOpen, setUpNextOpen] = useState(false);
  const upNextOpenedAtRef = useRef(0);
  const howToOpenedOnceRef = useRef(false);

  // Playing is the one thing you do here without touching the screen for minutes at
  // a time, which is exactly when a phone dims and sleeps. Hold the screen awake.
  useScreenWakeLock(true);

  const [loadedOrientation, setLoadedOrientation] = useState<CatalogOrientation | null>(null);
  const effectiveOrientation: CatalogOrientation = orientation !== 'any' ? orientation : (loadedOrientation ?? 'any');
  const rotateHint = useOrientationMismatch(effectiveOrientation);
  // Landscape game kept upright in a portrait phone: letterbox it.
  const [portraitAnyway, setPortraitAnyway] = useState(false);
  useEffect(() => {
    if (!rotateHint) setPortraitAnyway(false);
  }, [rotateHint]);
  const letterboxed = portraitAnyway && rotateHint && effectiveOrientation === 'landscape';

  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  const requestExit = useCallback(() => {
    if (document.fullscreenElement) return;
    onExitRef.current();
  }, []);
  const dismissMore = useCallback(() => setMoreOpen(false), []);

  const publisherCard = usePublisherCard(publisher, frameRef, dismissMore);
  const { closeIfOpen: closePublisherIfOpen } = publisherCard;
  const gameAuth = useGameAuthBridge(frameRef);
  const { closeModal: closeGameAuth } = gameAuth;
  const gameAuthOpenRef = useRef(gameAuth.modalOpen);
  gameAuthOpenRef.current = gameAuth.modalOpen;
  const howToOpenRef = useRef(howToOpen);
  howToOpenRef.current = howToOpen;
  const moreOpenRef = useRef(moreOpen);
  moreOpenRef.current = moreOpen;

  const notePlayerActivity = useCallback(() => {
    setPlayerEngaged(true);
    if (Date.now() - upNextOpenedAtRef.current > 700) {
      setUpNextOpen(false);
    }
  }, []);

  const revealChrome = useCallback(() => {
    setChromeManuallyHidden(false);
    setPlayerEngaged(true);
    setChromeIdle(false);
  }, []);

  const notePlayerEnd = useCallback(
    (outcome?: 'won' | 'lost' | 'quit') => {
      setPlayerEngaged(false);
      if (!chromeManuallyHidden) setChromeIdle(false);
      if (outcome !== 'quit' && nextGames.length > 0 && onPlayNext) {
        upNextOpenedAtRef.current = Date.now();
        setUpNextOpen(true);
      }
    },
    [chromeManuallyHidden, nextGames.length, onPlayNext],
  );

  const hideChrome = useCallback(() => {
    setChromeManuallyHidden(true);
    setChromeIdle(true);
    frameRef.current?.focus();
    frameRef.current?.contentWindow?.focus();
  }, []);

  // Closing hands focus to the game, not back to the trigger. In a player the next key
  // press is meant for the game: leaving focus on the button turns the next Space into
  // "reopen the card" instead of "fire".
  const closeHowTo = useCallback(() => {
    setHowToOpen(false);
    frameRef.current?.contentWindow?.focus();
  }, []);

  const escapeOrExit = useCallback(() => {
    if (gameAuthOpenRef.current) {
      closeGameAuth();
      return;
    }
    if (howToOpenRef.current) {
      closeHowTo();
      return;
    }
    if (closePublisherIfOpen()) return;
    requestExit();
  }, [requestExit, closeHowTo, closePublisherIfOpen, closeGameAuth]);

  // Fullscreen buys back the browser chrome — on a phone that's a third of the
  // screen. Unsupported on iPhone Safari, where `fullscreenEnabled` is false and
  // the control simply doesn't appear rather than failing on tap.
  const {
    fullscreen,
    canFullscreen,
    canOrientationLock,
    enterFullscreenAndLock,
    exitFullscreenAndUnlock,
    toggleFullscreen,
  } = useTheaterFullscreen({
    stageRef,
    frameRef,
    orientation: effectiveOrientation,
    agentOpen,
  });

  // The agent rail tracks the viewport itself; fullscreen has no bars.
  const fitsVisualViewport = useTheaterVisualViewport(!agentOpen && !fullscreen, stageRef);

  const quitGame = useCallback(() => {
    exitFullscreenAndUnlock();
    onExitRef.current();
  }, [exitFullscreenAndUnlock]);

  useEffect(() => {
    if (gameAuth.modalOpen && fullscreen) exitFullscreenAndUnlock();
  }, [gameAuth.modalOpen, fullscreen, exitFullscreenAndUnlock]);

  // Escape is handled twice on purpose: the window listener below covers the app's
  // own chrome, and this covers the game iframe, which holds focus while playing
  // and swallows its own key events.
  const player = useGamePlayer(
    frameRef,
    true,
    escapeOrExit,
    dismissMore,
    notePlayerActivity,
    notePlayerEnd,
    undefined,
    quitGame,
    { can: canFullscreen, active: fullscreen, toggle: toggleFullscreen },
  );

  // What the game says about itself, falling back to what the catalog says about it.
  // Derived every render rather than memoized on first value, because both sources
  // arrive late and at different times: on a deep-linked /play/<slug> the catalog never
  // arrives at all (the placeholder entry's `controls` stays empty) and the bridge report
  // is the only source there, while the bridge itself re-reports once GameKit has wired
  // its input. Recomputing is what lets the control appear when either one lands.
  const controlRows = resolveControlRows(player.controls, controls ?? '');
  // A pad counts on its own. A generated game on a phone can mount an on-screen pad while
  // shipping no legend, no hint and no catalog entry — naming its buttons is the whole
  // answer to "how do I play this", and gating the control on keyboard rows hid it.
  const hasControls =
    controlRows.length > 0 || Boolean(player.controls?.pad) || (player.controls?.padButtons.length ?? 0) > 0;

  useGameSaveBridge(frameRef, reportSlug);
  useWorldBridge(frameRef, reportSlug);
  usePresenceBridge(frameRef, reportSlug);
  useZoneBridge(frameRef, reportSlug);
  const voiceMeter = useVoiceMeterBridge(frameRef);
  const sensing = useSensingBridge(frameRef);
  useGamepadSpike(frameRef);
  const ownShell = useOwnShell({
    frameRef,
    menuRef: moreRef,
    menuOpen: moreOpen,
    setMenuOpen: setMoreOpen,
    // Permission buttons live on the bar and need a tap there.
    barNeeded: (sensing.engaged && sensing.needsPermission) || sensing.backdrop.engaged,
    onLapse: revealChrome,
  });
  const chromeIdle = barIdle && !ownShell.active;

  // The game reports its own (localized) title over the bridge. Prefer it: on a
  // direct `/play/<slug>` link there's no catalog entry to take a title from, so
  // the caller can only derive one from the slug.
  const displayTitle = player.meta?.title?.trim() || title;

  const authorLabel = submittedBy && !isPlatformAuthor(submittedBy) ? submittedBy : t('catalog.platformAuthor');
  const authorLink = creatorHandle && submittedBy && !isPlatformAuthor(submittedBy) ? creatorPath(creatorHandle) : null;

  // Phone bar is title · More · Exit; sound/fullscreen move into the menu. Track
  // the breakpoint in JS so we don't render an empty More control on desktop for
  // drafts that have no vote/share/report row.
  const isNarrow = useTheaterNarrow(agentOpen);
  const isMidWidth = useTheaterMidWidth(agentOpen);

  useEffect(() => {
    setMoreOpen(false);
    if (!fullscreen) {
      setChromeIdle(false);
      return;
    }
    // The bar is unmounted while fullscreen, and it holds both of the card's triggers.
    // A card left open there cannot be reopened from anywhere, and reappears unbidden
    // when fullscreen ends.
    setHowToOpen(false);
    setChromeIdle(true);
  }, [fullscreen]);

  // Gated on real game input: chrome stays while somebody is still orienting.
  // Focused controls stay reachable; repeated gameplay input does not reset the clock.
  useEffect(() => {
    if (chromeManuallyHidden || chromeIdle) return;
    if (!playerEngaged || chromeFocused || moreOpen || howToOpen) {
      setChromeIdle(false);
      return;
    }
    const timer = window.setTimeout(() => setChromeIdle(true), PLAYER_CHROME_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [chromeFocused, chromeIdle, chromeManuallyHidden, howToOpen, moreOpen, playerEngaged]);

  // The theater takes over the whole viewport, so keyboard focus has to come with
  // it — otherwise focus is left behind on the page underneath, and Escape (the
  // reflex for "get me out of here") does nothing. Focus returns on unmount.
  //
  // Mount-only, and separate from the Escape listener below on purpose: this effect
  // used to carry `moreOpen` in its deps, so opening an overlay re-ran it and the
  // `exitRef.focus()` here landed *after* the overlay's own focus call (child effects
  // run before parent effects) — the card opened with focus on the exit button.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    exitRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (!isEditable) {
        notePlayerActivity();
      }
      if (event.key === 'Escape') {
        if (isEditable) {
          (target as HTMLElement).blur();
          return;
        }
        // Innermost surface first: auth modal, card, menu, then leaving.
        if (gameAuthOpenRef.current) {
          closeGameAuth();
          return;
        }
        if (howToOpenRef.current) {
          closeHowTo();
          return;
        }
        if (closePublisherIfOpen()) return;
        if (moreOpenRef.current) {
          setMoreOpen(false);
          return;
        }
        requestExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestExit, closeHowTo, closePublisherIfOpen, notePlayerActivity, closeGameAuth]);

  // Close the overflow menu on an outside tap — phones have no hover to dismiss it.
  // Same-document chrome uses pointerdown here. Taps on the sandboxed game are
  // relayed by the player bridge (useGamePlayer → dismissMore) so the playfield
  // stays interactive — focus tricks don't fire reliably on mobile, and a
  // covering backdrop would steal the first tap.
  // Defer one tick so the opening click cannot close the menu in the same gesture.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const timer = window.setTimeout(() => {
      document.addEventListener('pointerdown', onPointer);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [moreOpen]);

  // The menu also has to exist wherever a control has shed into it. How-to-play and Mic
  // shed at 900px while sound and fullscreen shed at 768px, so between those widths a
  // game with no `reportSlug` (a draft, a generated game — no catalog entry, but the
  // game document still reports its own controls) — or a shout game that only needs Mic
  // — would have had the bar copy hidden by CSS and no menu to fall back to, and the
  // control would have vanished entirely.
  const shellMenu = player.shellMenu;
  const gameLanguage = useGameLanguage('slug' in source ? source.slug : reportSlug, frameRef, player.languages);
  const gameLinks = useGameLinks(reportSlug, links);
  const social = reportSlug ? gameSocialLinks(reportSlug, gameLinks, 'player_menu') : null;
  const showMoreMenu =
    ownShell.active ||
    Boolean(reportSlug) ||
    agentAvailable ||
    isNarrow ||
    shellMenu ||
    gameLanguage.options.length > 1 ||
    (hasControls && isMidWidth) ||
    (voiceMeter.available && isMidWidth);
  const openGameMenu = useCallback(() => {
    setMoreOpen(false);
    postGameHostMessage(frameRef.current, { type: 'pressEscape' });
  }, [frameRef]);

  const soundControl = (className: string) => (
    <button
      type="button"
      className={className}
      onClick={player.toggleSound}
      aria-pressed={player.muted}
      aria-label={player.muted ? t('player.soundOff') : t('player.soundOn')}
    >
      <PixelIcon name={player.muted ? 'mute' : 'sound'} size={13} />
      <span className="btn-label">{player.muted ? t('player.soundOff') : t('player.soundOn')}</span>
    </button>
  );

  const micLabel =
    voiceMeter.status === 'pending'
      ? t('player.micPending')
      : voiceMeter.status === 'denied'
        ? t('player.micDenied')
        : voiceMeter.status === 'unsupported'
          ? t('player.micUnsupported')
          : voiceMeter.live
            ? voiceMeter.device
              ? t('player.micOnDevice', { device: shortMic(voiceMeter.device) })
              : t('player.micOn')
            : t('player.micOff');

  const micControl = (className: string) =>
    voiceMeter.available ? (
      <button
        type="button"
        className={className}
        onClick={voiceMeter.toggle}
        aria-pressed={voiceMeter.live}
        aria-label={micLabel}
        title={voiceMeter.device ?? undefined}
        disabled={voiceMeter.status === 'unsupported' || voiceMeter.status === 'pending'}
      >
        <PixelIcon name="mic" size={13} />
        <span className="btn-label">{micLabel}</span>
      </button>
    ) : null;

  const micSwitchControl = (className: string) =>
    voiceMeter.available && voiceMeter.canSwitch ? (
      <button
        type="button"
        className={className}
        onClick={() => void voiceMeter.switchMic()}
        aria-label={t('player.micSwitch')}
        title={t('player.micSwitch')}
      >
        <PixelIcon name="handover" size={13} />
        <span className="btn-label">{t('player.micSwitchShort')}</span>
      </button>
    ) : null;

  // The one thing a player needs before the first key press, and the game's own copy of
  // it is hidden inside the frame by HIDE_CHROME. Reuses `theater-menu-item` in the
  // overflow menu so the four hand-enumerated selector lists in styles.css keep working.
  const howToPlayControl = (className: string, via: 'bar' | 'more') =>
    hasControls ? (
      <button
        type="button"
        className={className}
        onClick={() => {
          setMoreOpen(false);
          setHowToOpen(true);
          // Same population as `play_started`: published games only. Drafts and
          // generated playtests must not inflate the open-rate numerator against a
          // denominator that only counts real catalog plays.
          if (!reportSlug) return;
          const reopen = howToOpenedOnceRef.current;
          howToOpenedOnceRef.current = true;
          recordVisitEvent({
            type: 'how_to_play_opened',
            via,
            ...(reopen ? { reopen: true as const } : {}),
          });
        }}
        aria-haspopup="dialog"
        aria-expanded={howToOpen}
        aria-label={t('player.howToPlay')}
      >
        <PixelIcon name="gamepad" size={13} />
        <span className="btn-label">{t('player.howToPlay')}</span>
      </button>
    ) : null;

  const nextGamePrimary = nextGames[0] ?? null;
  const handlePlayNext = useCallback(
    (game: CatalogEntry, nextVia?: PlayVia) => {
      setMoreOpen(false);
      setUpNextOpen(false);
      onPlayNext?.(game, nextVia);
    },
    [onPlayNext],
  );

  const fullscreenControl = (className: string) =>
    canFullscreen ? (
      <button
        type="button"
        className={className}
        onClick={toggleFullscreen}
        aria-pressed={fullscreen}
        aria-label={fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')}
      >
        <PixelIcon name={fullscreen ? 'collapse' : 'expand'} size={13} />
        <span className="btn-label">{fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')}</span>
      </button>
    ) : null;

  return (
    <section
      className={`panel stage is-playing-full-viewport${fullscreen ? ' is-native-fullscreen' : ''}${chromeIdle ? ' is-player-idle' : ''}${shellMenu ? ' has-shell-menu' : ''}${ownShell.active ? ' is-own-shell' : ''}${agentOpen ? ' has-agent-panel' : ''}${tracksViewport ? ' is-viewport-tracked' : ''}${fitsVisualViewport ? ' is-visual-fit' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      ref={stageRef}
    >
      {chromeIdle && (
        <button
          type="button"
          className="theater-reveal-btn"
          aria-label={t('player.showControls')}
          title={t('player.showControls')}
          // Click, not pointerdown: press used to land on Exit.
          onClick={revealChrome}
        >
          <PixelIcon name="chevronDown" size={15} />
        </button>
      )}
      {(!fullscreen || !chromeIdle) && (
        <div
          className={`game-theater-bar${chromeIdle ? ' is-idle' : ''}`}
          aria-hidden={chromeIdle}
          onFocusCapture={() => setChromeFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setChromeFocused(false);
          }}
        >
          <div className="game-theater-meta">
            {badge && (
              <span className="theater-badge" title={t('ai.generatedTooltip')}>
                <PixelIcon name={badge.icon} size={12} /> {badge.label}
              </span>
            )}
            <h2 className="theater-title">
              <span className="theater-title-text">{displayTitle}</span>
              <span className="theater-author">
                {publisherCard.publisher ? (
                  <PublisherByline card={publisherCard} />
                ) : authorLink ? (
                  <>
                    {t('player.byAuthorPrefix')}
                    <a className="theater-author-link" href={authorLink}>
                      {authorLabel}
                    </a>
                  </>
                ) : (
                  t('player.byAuthor', { author: authorLabel })
                )}
              </span>
            </h2>
            {player.meta?.desc ? <span className="theater-desc">{player.meta.desc}</span> : meta}
          </div>
          <div className="game-theater-actions">
            {reportSlug && !ownShell.active ? <VoteWidget slug={reportSlug} /> : null}
            <TheaterNextAction
              nextGame={nextGamePrimary}
              onPlayNext={onPlayNext ? handlePlayNext : undefined}
              variant="bar"
            />
            {/* iOS only: motion needs a permission that must be requested from a real
                gesture on the shell's own chrome. Disappears once granted; on Android
                and desktop it never appears at all. */}
            {sensing.engaged && sensing.supported && sensing.needsPermission && (
              <button
                type="button"
                className="secondary-btn tilt-btn"
                onClick={sensing.request}
                title={t('sensing.explain')}
                aria-label={t('sensing.enableAria')}
              >
                <PixelIcon name="phone" size={13} />
                <span className="btn-label">{t('sensing.enable')}</span>
              </button>
            )}
            {/* Camera backdrop: always an explicit tap — never auto-start, even where
                the browser would not re-prompt. Stop swaps in place once live. */}
            {sensing.backdrop.engaged && sensing.backdrop.supported && !sensing.backdrop.live && (
              <button
                type="button"
                className="secondary-btn camera-btn"
                onClick={sensing.backdrop.start}
                title={sensing.hand.engaged ? t('sensing.cameraHandExplain') : t('sensing.cameraExplain')}
                aria-label={sensing.hand.engaged ? t('sensing.cameraHandStartAria') : t('sensing.cameraStartAria')}
              >
                <PixelIcon name="phone" size={13} />
                <span className="btn-label">{t('sensing.cameraStart')}</span>
              </button>
            )}
            {sensing.backdrop.engaged && sensing.backdrop.live && (
              <button
                type="button"
                className="secondary-btn camera-btn is-live"
                onClick={sensing.backdrop.stop}
                title={t('sensing.cameraLive')}
                aria-label={t('sensing.cameraStop')}
              >
                <PixelIcon name="phone" size={13} />
                <span className="btn-label">{t('sensing.cameraStop')}</span>
              </button>
            )}
            {/* Desktop: sound + fullscreen sit on the bar. Phone: they move into More. */}
            {howToPlayControl('secondary-btn howto-btn howto-bar', 'bar')}
            {soundControl('secondary-btn sound-btn theater-desktop-chrome')}
            {/* Mic sheds at 900px with How-to-play (not 768px with sound) — Polish
                "Mikrofon: …" labels otherwise clip the title at mid widths. */}
            {micControl('secondary-btn mic-btn mic-bar')}
            {micSwitchControl('secondary-btn mic-btn mic-bar')}
            {fullscreenControl('secondary-btn fullscreen-btn theater-desktop-chrome')}
            {showMoreMenu && (
              <div className={`theater-more${moreOpen ? ' is-open' : ''}`} ref={moreRef}>
                <button
                  type="button"
                  className="secondary-btn theater-more-btn"
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  aria-label={shellMenu ? t('player.moreActions') : t('player.menu')}
                  onClick={() => {
                    // A game may register its languages long after load.
                    if (!moreOpen) postGameHostMessage(frameRef.current, { type: 'hello' });
                    setMoreOpen((open) => !open);
                  }}
                >
                  {/* Stay a hamburger when open — swapping to X sat next to Exit and
                      read as two close buttons. Highlight communicates open state. */}
                  <PixelIcon name="menu" size={14} />
                </button>
                <div className="theater-more-panel" role="menu">
                  {ownShell.active && (
                    <OwnShellMenuHeader
                      title={displayTitle}
                      author={publisherCard.publisher?.legalNameEn ?? authorLabel}
                      badge={badge}
                      slug={reportSlug}
                    />
                  )}
                  {/* The game's own button already paused it; Escape would resume. */}
                  {shellMenu && !ownShell.active && (
                    <>
                      <button
                        type="button"
                        className="theater-menu-item theater-game-menu"
                        role="menuitem"
                        onClick={openGameMenu}
                      >
                        <PixelIcon name="menu" size={13} />
                        <span className="btn-label">{t('player.menu')}</span>
                      </button>
                      <div className="theater-menu-divider" role="separator" />
                    </>
                  )}
                  {howToPlayControl('theater-menu-item howto-menu', 'more')}
                  <GameLanguageMenuItem
                    language={gameLanguage}
                    onChosen={() => {
                      setMoreOpen(false);
                      frameRef.current?.contentWindow?.focus();
                    }}
                  />
                  <PublisherMenuItem card={publisherCard} />
                  {agentAvailable ? (
                    <button
                      type="button"
                      className="theater-menu-item"
                      role="menuitem"
                      aria-pressed={agentOpen}
                      onClick={() => {
                        setMoreOpen(false);
                        setAgentWanted((open) => !open);
                      }}
                    >
                      <PixelIcon name="gamepad" size={13} />
                      <span className="btn-label">{t('player.agent.menu')}</span>
                    </button>
                  ) : null}
                  {micControl('theater-menu-item mic-menu')}
                  {micSwitchControl('theater-menu-item mic-menu')}
                  {soundControl('theater-menu-item theater-mobile-chrome')}
                  {fullscreenControl('theater-menu-item theater-mobile-chrome')}
                  <TheaterNextAction
                    nextGame={nextGamePrimary}
                    onPlayNext={onPlayNext ? handlePlayNext : undefined}
                    variant="menu"
                  />
                  {reportSlug && (
                    <>
                      <div className="theater-menu-divider theater-mobile-chrome" role="separator" />
                      <PlayerFeedbackWidget slug={reportSlug} />
                      <ProposeChangeWidget slug={reportSlug} />
                      {/* The way out of the player and onto the game's own page —
                          releases, code, the board. Every published game has one. */}
                      <a className="theater-menu-item" href={gamePath(gamePageHandle({ creatorHandle }), reportSlug)}>
                        <PixelIcon name="folder" size={13} /> {t('player.aboutGame')}
                      </a>
                      {/* New tab: the link is for after the game, not instead of it. */}
                      {social?.youtube ? (
                        <a
                          className="theater-menu-item"
                          href={social.youtube}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <PixelIcon name="play" size={13} /> {t('player.videos')}
                        </a>
                      ) : null}
                      {social ? (
                        <a className="theater-menu-item" href={social.x} target="_blank" rel="noreferrer noopener">
                          <PixelIcon name="share" size={13} /> {t('player.followX')}
                        </a>
                      ) : null}
                      {gameLinks?.source ? (
                        <a
                          className="theater-menu-item"
                          href={gameLinks.source}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <PixelIcon name="code" size={13} /> {t('player.source')}
                        </a>
                      ) : null}
                      {/* Shares the play permalink: someone handed a game link expects
                          to land in the game. The game page shares itself instead. */}
                      <ShareGameButton slug={reportSlug} title={displayTitle} />
                      <PlayerGameReport slug={reportSlug} title={displayTitle} />
                    </>
                  )}
                  <div className="theater-menu-divider theater-mobile-chrome" role="separator" />
                  <button
                    type="button"
                    className="theater-menu-item theater-exit-item theater-mobile-chrome"
                    role="menuitem"
                    onClick={onExit}
                  >
                    <PixelIcon name="close" size={13} />
                    <span className="btn-label">{t('player.exitGame')}</span>
                  </button>
                </div>
              </div>
            )}
            <button
              className="secondary-btn exit-btn theater-desktop-chrome"
              onClick={onExit}
              ref={exitRef}
              aria-label={t('catalog.exitPlayer', { defaultValue: 'Close' })}
              title={t('catalog.exitPlayer', { defaultValue: 'Close' })}
            >
              <PixelIcon name="close" size={14} />
            </button>
            <button
              type="button"
              className="secondary-btn theater-hide-btn"
              onClick={hideChrome}
              aria-label={t('player.hideControls')}
              title={t('player.hideControls')}
            >
              <PixelIcon name="chevronUp" size={15} />
            </button>
          </div>
        </div>
      )}
      <div
        className={`game-viewport-container${sensing.backdrop.live ? ' has-camera-backdrop' : ''}${letterboxed ? ' is-portrait-letterbox' : ''}`}
      >
        {/* Shell-owned camera under the sandboxed iframe. Pixels never cross the
            bridge — the game only learns a boolean. Mirrored for front camera. */}
        {sensing.backdrop.live && sensing.backdrop.stream ? (
          <BackdropVideo stream={sensing.backdrop.stream} facing={sensing.backdrop.facing} />
        ) : null}
        {'slug' in source ? (
          <PublishedGameFrame
            key={source.slug}
            slug={source.slug}
            reviewVersion={source.reviewVersion}
            loadedGame={source.loadedGame}
            title={title}
            frameRef={frameRef}
            embed
            via={via}
            agentMode={agentOpen}
            agentBridge={agentBridge ?? null}
            agentBridgePending={agentBridge === undefined}
            language={gameLanguage.documentLanguage}
            onOrientation={setLoadedOrientation}
            onPublisher={publisherCard.setLoaded}
            onOwnShell={ownShell.setApproved}
          />
        ) : agentBridge === undefined ? (
          <GameLoadScreen onExit={onExit} />
        ) : (
          <GameFrame
            title={title}
            html={source.html}
            frameRef={frameRef}
            embed
            agentBridge={agentBridge}
            language={gameLanguage.documentLanguage}
          />
        )}
        {sensing.backdrop.live ? (
          <div className="theater-camera-indicator" role="status" aria-live="polite">
            <span className="theater-camera-dot" aria-hidden="true" />
            {t('sensing.cameraLive')}
            {sensing.hand.engaged
              ? sensing.hand.tracking
                ? ` · ${t('sensing.handTracking')}`
                : ` · ${t('sensing.handLoading')}`
              : null}
          </div>
        ) : null}
        {upNextOpen && onPlayNext && nextGames.length > 0 ? (
          <TheaterUpNext nextGames={nextGames} onPlayNext={handlePlayNext} onDismiss={() => setUpNextOpen(false)} />
        ) : null}
        <TheaterRotatePrompt
          rotateHint={rotateHint}
          effectiveOrientation={effectiveOrientation}
          canLock={canFullscreen && canOrientationLock && !fullscreen}
          onLock={enterFullscreenAndLock}
          onDismiss={() => setPortraitAnyway(true)}
        />
      </div>
      {/* After the iframe in DOM order + high z-index so it isn't buried under the
          game surface. Escape still exits fullscreen via the browser. */}
      {fullscreen && !ownShell.active ? (
        <button
          type="button"
          className="theater-exit-fullscreen"
          onClick={toggleFullscreen}
          aria-label={t('player.exitFullscreen')}
          title={t('player.exitFullscreen')}
        >
          <PixelIcon name="close" size={16} />
        </button>
      ) : null}
      <AgentPlayPanel open={agentOpen} frameRef={frameRef} onClose={() => setAgentWanted(false)} />
      <HowToPlayPanel
        open={howToOpen}
        rows={controlRows}
        gameTitle={displayTitle}
        touch={touch}
        padReported={player.controls?.pad ?? false}
        padButtons={player.controls?.padButtons ?? []}
        onClose={closeHowTo}
      />
      <PublisherPanel card={publisherCard} gameTitle={displayTitle} />
      <AuthModal
        isOpen={gameAuth.modalOpen}
        onClose={gameAuth.closeModal}
        title={t('auth.gameSignInTitle')}
        subtitle={t('auth.gameSignInSubtitle', { game: displayTitle })}
      />
    </section>
  );
}
