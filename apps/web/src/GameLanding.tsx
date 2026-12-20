import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_LANDING_SANDBOX } from '@gamedevpl/contract';
import { landingPortMessage, messageFromLandingFrame, newLandingNonce, withLandingNonce } from './landingMessage.js';
import { PixelIcon } from './PixelIcon.js';

// No `ready` by then: the default page stays.
const READY_TIMEOUT_MS = 8_000;
const READY_AFTER_LOAD_MS = 3_000;

type LandingState = 'pending' | 'shown' | 'failed';

// Approved landing, keyed on src; docs/game-landings.md.
export function GameLanding({
  title,
  src,
  studioHref,
  preview = false,
  fallback,
  onPlay,
  onPlayTogether,
  onNavigate,
  onShowDetails,
}: {
  title: string;
  src: string;
  studioHref: string | null;
  // A member's preview of a build, not what visitors see.
  preview?: boolean;
  fallback: ReactNode;
  onPlay: () => void;
  onPlayTogether: (() => void) | null;
  onNavigate: (path: string) => void;
  onShowDetails: () => void;
}) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<LandingState>('pending');
  const handlers = useRef({ onPlay, onPlayTogether, onNavigate, onShowDetails });
  handlers.current = { onPlay, onPlayTogether, onNavigate, onShowDetails };

  // The frame fills the viewport under whatever sits above it.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || state !== 'shown') return;
    const top = frame.getBoundingClientRect().top + window.scrollY;
    frame.style.setProperty('--game-landing-offset', `${Math.round(top)}px`);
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

  useEffect(() => {
    let ready = false;
    const onPortMessage = (event: MessageEvent) => {
      const message = landingPortMessage(event.data);
      if (!message) return;
      if (message.type === 'ready') {
        ready = true;
        setState((current) => (current === 'pending' ? 'shown' : current));
        return;
      }
      // Commands count only from a document that said ready.
      if (!ready) return;
      const current = handlers.current;
      if (message.type === 'play') current.onPlay();
      else if (message.type === 'play-together') current.onPlayTogether?.();
      else if (message.type === 'details') current.onShowDetails();
      else if (message.type === 'open') window.open(message.url, '_blank', 'noopener,noreferrer');
      else if (message.type === 'navigate') current.onNavigate(message.path);
    };
    const onMessage = (event: MessageEvent) => {
      if (port.current) return;
      const offered = messageFromLandingFrame(event, frameRef.current, loads.current > 1, nonce);
      if (!offered) return;
      port.current = offered;
      offered.onmessage = onPortMessage;
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      port.current?.close();
      port.current = null;
    };
  }, [nonce]);

  if (state === 'failed') return <>{fallback}</>;
  const shown = state === 'shown';

  return (
    <>
      {shown ? null : fallback}
      <article className={shown ? 'game-landing' : 'game-landing game-landing--pending'} aria-hidden={!shown}>
        <h1 className="game-landing-title">{title}</h1>
        <nav className="game-landing-bar" aria-label={t('gamePage.actions')}>
          <a
            className="game-landing-home"
            href="/"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('/');
            }}
          >
            gamedev<span>.pl</span>
          </a>
          {preview ? (
            <span className="game-landing-preview" data-testid="game-landing-preview">
              {t('gamePage.landingPreview')}
            </span>
          ) : null}
          <button type="button" className="secondary-btn" onClick={onShowDetails}>
            <PixelIcon name="eye" size={12} /> {t('gamePage.details')}
          </button>
          {studioHref ? (
            <a
              className="secondary-btn"
              href={studioHref}
              onClick={(event) => {
                event.preventDefault();
                onNavigate(studioHref);
              }}
            >
              <PixelIcon name="wrench" size={12} /> {t('gamePage.openStudio')}
            </a>
          ) : null}
        </nav>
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
