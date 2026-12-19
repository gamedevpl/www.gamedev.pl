import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_LANDING_SANDBOX } from '@gamedevpl/contract';
import { messageFromLandingFrame } from './landingMessage.js';
import { PixelIcon } from './PixelIcon.js';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

function gameLandingSrc(slug: string, version: string, language: string): string {
  const lang = language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
  return `${API_BASE}/api/games/${encodeURIComponent(slug)}/landing?v=${encodeURIComponent(version)}&lang=${lang}`;
}

// Operator-approved landing, sandboxed like a game; docs/game-landings.md.
export function GameLanding({
  slug,
  title,
  version,
  studioHref,
  onPlay,
  onPlayTogether,
  onNavigate,
  onShowDetails,
}: {
  slug: string;
  title: string;
  version: string;
  studioHref: string | null;
  onPlay: () => void;
  onPlayTogether: (() => void) | null;
  onNavigate: (path: string) => void;
  onShowDetails: () => void;
}) {
  const { t, i18n } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const handlers = useRef({ onPlay, onPlayTogether, onNavigate, onShowDetails });
  handlers.current = { onPlay, onPlayTogether, onNavigate, onShowDetails };

  // The frame fills the viewport under whatever sits above it.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const top = frame.getBoundingClientRect().top + window.scrollY;
    frame.style.setProperty('--game-landing-offset', `${Math.round(top)}px`);
  }, []);

  // A second load means the landing navigated itself; its messages stop counting.
  const loads = useRef(0);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = messageFromLandingFrame(event, frameRef.current, loads.current > 1);
      if (!message) return;
      const current = handlers.current;
      if (message.type === 'play') current.onPlay();
      else if (message.type === 'play-together') current.onPlayTogether?.();
      else if (message.type === 'details') current.onShowDetails();
      else current.onNavigate(message.path);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <article className="game-landing">
      <h1 className="game-landing-title">{title}</h1>
      <iframe
        ref={frameRef}
        className="game-landing-frame"
        title={t('gamePage.landingFrameTitle', { title })}
        // Never add allow-same-origin: docs/security-model.md.
        sandbox={GAME_LANDING_SANDBOX}
        onLoad={() => {
          loads.current += 1;
        }}
        src={gameLandingSrc(slug, version, i18n.resolvedLanguage ?? i18n.language)}
      />
      <nav className="game-landing-bar" aria-label={t('gamePage.actions')}>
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
    </article>
  );
}
