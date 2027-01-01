import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ALL_RELEASE_STORES,
  GAME_LANDING_SANDBOX,
  RELEASE_STORES,
  embeddedProducts,
  gameLandingMiniAllowed,
  gameLandingVideoAllowed,
  type StoreUrls,
  type GameLandingMessage,
  type ReleaseChoice,
  type ReleaseStore,
} from '@gamedevpl/contract';
import {
  landingPortMessage,
  landingTapMessage,
  messageFromLandingFrame,
  newLandingNonce,
  withLandingNonce,
} from './landingMessage.js';
import { GamePageLoading } from './GamePageLoading.js';
import { SiteLegalLinks } from './SiteFooter.js';
import { PixelIcon } from './PixelIcon.js';
import type { LandingMetrics } from './landingMetrics.js';
import { useReleaseButtons } from './useReleaseButtons.js';
import { useLandingRefresh } from './useLandingRefresh.js';
import type { GamePage } from './gamePageApi.js';
import { LanguageSwitcher } from './LanguageSwitcher.js';
import { landingVisitMessage, storeHandoffHref } from './storeHandoff.js';
import { openOutside } from './openOutside.js';

// Only show the default page when the landing misses its deadline.
const ReleaseAlertDialog = lazy(() => import('./ReleaseAlertDialog.js'));
const READY_TIMEOUT_MS = 8_000;
const READY_AFTER_LOAD_MS = 3_000;

type LandingState = 'pending' | 'shown' | 'failed';

// Approved landing, keyed on src; docs/game-landings.md.
export function GameLanding({
  title,
  slug,
  storeUrls,
  wishlistUrls,
  awaitingRelease,
  markets,
  src,
  favicon,
  studioHref,
  preview = false,
  metrics,
  signedIn,
  refreshPaused,
  covered = false,
  onRefresh,
  fallback,
  onPlay,
  onPlayTogether,
  onNavigate,
}: {
  title: string;
  slug: string;
  storeUrls?: StoreUrls | undefined;
  wishlistUrls?: StoreUrls | undefined;
  markets?: ReleaseStore[] | undefined;
  awaitingRelease?: ReleaseStore[] | undefined;
  src: string;
  favicon?: string | undefined;
  studioHref: string | null;
  // A member's preview of a build, not what visitors see.
  preview?: boolean;
  metrics?: LandingMetrics | undefined;
  signedIn: boolean;
  refreshPaused: boolean;
  // A game is open over the landing.
  covered?: boolean;
  onRefresh: (page: GamePage) => void;
  fallback: ReactNode;
  onPlay: () => void;
  onPlayTogether: (() => void) | null;
  onNavigate: (path: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const openLabel = i18n.language.startsWith('pl') ? 'Otwórz' : 'Open';
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<LandingState>('pending');
  const [customTrigger, setCustomTrigger] = useState(false);
  const [alertStore, setAlertStore] = useState<ReleaseChoice | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useLandingRefresh({
    slug,
    paused: preview || refreshPaused || menuOpen || alertStore !== null,
    onRefresh,
  });
  useEffect(() => {
    if (state === 'shown' && !preview) return metrics?.show();
  }, [metrics, preview, state]);
  const menuRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onPlay, onPlayTogether, onNavigate });
  handlers.current = { onPlay, onPlayTogether, onNavigate };

  useLayoutEffect(() => {
    if (state !== 'shown' || preview || !favicon) return;
    const url = new URL(src, document.baseURI);
    url.pathname += '/favicon.png';
    url.search = new URLSearchParams({ v: favicon }).toString();
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.type = 'image/png';
    icon.href = url.href;
    const previous = document.head.querySelector('link[rel="icon"]');
    if (previous) previous.replaceWith(icon);
    else document.head.append(icon);
    return () => {
      if (previous) icon.replaceWith(previous);
      else icon.remove();
    };
  }, [state, preview, src, favicon]);

  // The frame fills the viewport under whatever sits above it.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || state !== 'shown') return;
    const top = frame.getBoundingClientRect().top + window.scrollY;
    frame.parentElement?.style.setProperty('--game-landing-offset', `${Math.round(top)}px`);
  }, [state]);

  // Browsers refuse a frame's own focus() before a click.
  useEffect(() => {
    const active = document.activeElement;
    if (state === 'shown' && (!active || active === document.body)) frameRef.current?.focus({ preventScroll: true });
  }, [state]);

  // A second load means the landing navigated itself; its messages stop counting.
  const loads = useRef(0);

  useEffect(() => {
    if (state !== 'pending') return;
    const timer = window.setTimeout(() => setState('failed'), READY_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  // One nonce per mount; only its echo gets the port.
  const [nonce] = useState(newLandingNonce);
  const port = useRef<MessagePort | null>(null);
  const reportSaved = useReleaseButtons({
    port,
    slug,
    signedIn,
    active: state === 'shown' && !preview,
    alertStore,
    markets,
  });

  // The landing stays mounted under the theater, so tell it to go quiet.
  const wasCovered = useRef(false);
  useEffect(() => {
    if (state !== 'shown' || covered === wasCovered.current) return;
    wasCovered.current = covered;
    port.current?.postMessage({ type: 'cover', on: covered });
  }, [covered, state]);

  useEffect(() => {
    let ready = false;
    let expiry: number | undefined;
    function setTrigger(visible: boolean) {
      window.clearTimeout(expiry);
      expiry = visible ? window.setTimeout(() => setTrigger(false), 7000) : undefined;
      setCustomTrigger(visible);
    }
    const onPortMessage = (event: MessageEvent) => {
      const message = landingPortMessage(event.data);
      if (message) onCommand(message);
    };
    const onCommand = (message: GameLandingMessage) => {
      if (message.type === 'ready') {
        if (ready) return;
        port.current?.postMessage({ type: 'menu-init', taps: true });
        const visit = landingVisitMessage(window.location.search);
        if (visit) port.current?.postMessage(visit);
        if (markets) {
          const pl = openLabel === 'Otwórz';
          port.current?.postMessage({
            type: 'release-init',
            stores: markets,
            live: Object.keys(storeUrls ?? {}),
            allStores: true,
            openLabel,
            wishlist: Object.keys(wishlistUrls ?? {}),
            names: RELEASE_STORES,
            notify: pl ? 'Powiadom' : 'Notify me',
            savedLabel: pl ? 'Zapisano' : 'Saved',
            storesLabel: pl ? 'Sklepy' : 'Stores',
          });
        }
        ready = true;
        setState((current) => (current === 'pending' ? 'shown' : current));
        return;
      }
      // Commands count only from a document that said ready.
      if (!ready) return;
      if (message.type === 'scroll-depth') {
        metrics?.scroll(message.depth);
        return;
      }
      if (message.type === 'release-alert') {
        const market = message.store;
        if (market === ALL_RELEASE_STORES) {
          if (!markets?.some((store) => !storeUrls?.[store])) return;
          setMenuOpen(false);
          metrics?.mark('notify');
          setAlertStore((current) => current ?? market);
        } else if (markets?.includes(market)) {
          setMenuOpen(false);
          const liveUrl = message.wishlist ? wishlistUrls?.[market] : storeUrls?.[market];
          if (message.wishlist && !liveUrl) return;
          if (liveUrl) {
            metrics?.mark('stores');
            openOutside(storeHandoffHref(liveUrl, window.location.search));
            return;
          }
          metrics?.mark('notify');
          setAlertStore((current) => current ?? market);
        }
        return;
      }
      if (message.type === 'menu-trigger') {
        setTrigger(message.visible);
        return;
      }
      if (message.type === 'menu') {
        if (expiry !== undefined) setMenuOpen(true);
        return;
      }
      const current = handlers.current;
      if (message.type === 'play') {
        metrics?.mark('plays');
        current.onPlay();
      } else if (message.type === 'play-together' && current.onPlayTogether) {
        metrics?.mark('plays');
        current.onPlayTogether();
      } else if (
        message.type === 'open' &&
        [storeUrls, wishlistUrls, embeddedProducts[slug]].some((set) => Object.values(set ?? {}).includes(message.url))
      ) {
        metrics?.mark('stores');
        openOutside(storeHandoffHref(message.url, window.location.search));
      } else if (
        message.type === 'open' &&
        (gameLandingVideoAllowed(slug, message.url) || gameLandingMiniAllowed(slug, message.url))
      ) {
        openOutside(message.url);
      } else if (message.type === 'navigate') current.onNavigate(message.path);
    };
    const onMessage = (event: MessageEvent) => {
      if (port.current) {
        const tap = landingTapMessage(event, frameRef.current, loads.current > 1, nonce);
        if (!tap) return;
        // Reminder dialogs stay on the port.
        if (tap.type === 'release-alert') {
          const urls = tap.wishlist ? wishlistUrls : storeUrls;
          if (tap.store === ALL_RELEASE_STORES || !urls?.[tap.store]) return;
        }
        onCommand(tap);
        return;
      }
      const offered = messageFromLandingFrame(event, frameRef.current, loads.current > 1, nonce);
      if (!offered) return;
      port.current = offered;
      offered.onmessage = onPortMessage;
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearTimeout(expiry);
      window.removeEventListener('message', onMessage);
      port.current?.close();
      port.current = null;
    };
  }, [nonce, slug, storeUrls, openLabel, wishlistUrls, markets, metrics]);

  useLayoutEffect(() => {
    if (!customTrigger) return;
    port.current?.postMessage({ type: 'menu-state', open: menuOpen });
    if (menuOpen) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [customTrigger, menuOpen]);

  // A tap or Escape outside closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      if (customTrigger) port.current?.postMessage({ type: 'menu-state', open: false, focus: true });
      else menuRef.current?.querySelector('button')?.focus();
    };
    // Next tick, so the opening tap does not close it.
    const timer = window.setTimeout(() => document.addEventListener('pointerdown', onPointer), 0);
    document.addEventListener('keydown', onKey);
    // A tap on the landing itself moves focus into the frame.
    const onBlur = () => setMenuOpen(false);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, customTrigger]);

  const go = (path: string) => (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setMenuOpen(false);
    onNavigate(path);
  };

  if (state === 'failed') return <>{fallback}</>;
  const shown = state === 'shown';

  return (
    <>
      {shown ? null : <GamePageLoading />}
      {preview ? (
        <div className="game-landing-preview" hidden={!shown} data-testid="game-landing-preview">
          {t('gamePage.landingPreview')}
        </div>
      ) : null}
      <article className={shown ? 'game-landing' : 'game-landing game-landing--pending'} aria-hidden={!shown}>
        <h1 className="game-landing-title">{title}</h1>
        {customTrigger && menuOpen ? <div className="game-landing-menu-shield" /> : null}
        <div className={`game-landing-menu theater-more${menuOpen ? ' is-open' : ''}`} ref={menuRef}>
          {customTrigger ? (
            <span className="game-landing-trigger-space" aria-hidden="true" />
          ) : (
            <button
              type="button"
              className="theater-reveal-btn theater-more-btn"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label={t('gamePage.actions')}
              title={t('gamePage.actions')}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <PixelIcon name="menu" size={21} />
            </button>
          )}
          <div className="theater-more-panel">
            <nav role="menu" aria-label={t('gamePage.actions')}>
              <div className="game-landing-bar" role="none">
                <a className="theater-menu-item game-landing-home" role="menuitem" href="/" onClick={go('/')}>
                  <PixelIcon name="globe" size={15} />
                  <span className="btn-label">
                    gamedev<span>.pl</span>
                  </span>
                </a>
                {menuOpen ? <LanguageSwitcher inMenu /> : null}
              </div>
              {awaitingRelease?.map((market) => (
                <button
                  type="button"
                  className="theater-menu-item"
                  role="menuitem"
                  key={market}
                  onClick={() => {
                    setMenuOpen(false);
                    setAlertStore(market);
                  }}
                >
                  {t('release.manageStore')} · {RELEASE_STORES[market]}
                </button>
              ))}
              {studioHref ? (
                <>
                  <span className="theater-menu-divider" role="separator" />
                  <a className="theater-menu-item" role="menuitem" href={studioHref} onClick={go(studioHref)}>
                    <PixelIcon name="wrench" size={15} />
                    <span className="btn-label">{t('gamePage.openStudio')}</span>
                  </a>
                </>
              ) : null}
            </nav>
            {menuOpen ? (
              <details className="game-landing-legal">
                <summary>{t('footer.legalNav')}</summary>
                <SiteLegalLinks />
              </details>
            ) : null}
          </div>
        </div>
        {shown && alertStore ? (
          <Suspense fallback={null}>
            <ReleaseAlertDialog
              slug={slug}
              title={title}
              market={alertStore}
              upcoming={markets?.filter((store) => !storeUrls?.[store])}
              onSavedChange={reportSaved}
              preview={preview}
              close={(saved) => {
                setAlertStore(null);
                port.current?.postMessage({ type: 'release-close', saved });
              }}
            />
          </Suspense>
        ) : null}
        <iframe
          ref={frameRef}
          className="game-landing-frame"
          title={t('gamePage.landingFrameTitle', { title })}
          tabIndex={shown ? undefined : -1}
          // Never add allow-same-origin: docs/security-model.md.
          sandbox={GAME_LANDING_SANDBOX}
          onLoad={() => {
            loads.current += 1;
            // The frame navigated itself: its channel is over.
            if (loads.current > 1) {
              setMenuOpen(false);
              setAlertStore(null);
              setCustomTrigger(false);
              port.current?.close();
              port.current = null;
            }
            // Loaded without saying ready (an error page, a script that threw).
            window.setTimeout(
              () => setState((current) => (current === 'pending' ? 'failed' : current)),
              READY_AFTER_LOAD_MS,
            );
          }}
          src={withLandingNonce(src, nonce)}
        />
      </article>
    </>
  );
}
