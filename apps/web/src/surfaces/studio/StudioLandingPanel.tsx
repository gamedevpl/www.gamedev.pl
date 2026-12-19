import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_LANDING_SANDBOX, type GameLandingStatus } from '@gamedevpl/contract';
import { useAuth } from '../../AuthContext.js';
import { gamePath } from '../../core/router.js';
import { fetchLandingStatus, gameLandingPreviewSrc } from '../../landingMessage.js';
import { PixelIcon } from '../../PixelIcon.js';
import './studio-landing.css';

// Landing pane: allowlist, what visitors see, newest build's preview.
export function StudioLandingPanel({
  slug,
  live,
  onNavigate,
}: {
  slug: string;
  // Published: the game's address exists, so the preview can open there.
  live: boolean;
  onNavigate?: (path: string) => void;
}): JSX.Element {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [status, setStatus] = useState<GameLandingStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus(null);
    setFailed(false);
    fetchLandingStatus(slug).then(
      (next) => !cancelled && setStatus(next),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (failed) return <p className="studio-rail-empty">{t('studioPanel.landing.error')}</p>;
  if (!status) return <p className="studio-rail-empty" aria-busy="true" />;

  const language = i18n.resolvedLanguage ?? i18n.language;
  const latest = status.latest;
  const pageHref =
    latest && live && user?.handle
      ? `${gamePath(user.handle, slug)}?landing=preview&version=${encodeURIComponent(latest.version)}`
      : null;

  return (
    <section className="studio-rail-section studio-landing" data-testid="studio-landing-panel">
      <p className="studio-landing-intro">{t('studioPanel.landing.intro')}</p>
      <p className={status.allowed ? 'studio-landing-allowed' : 'studio-landing-blocked'}>
        {t(status.allowed ? 'studioPanel.landing.allowed' : 'studioPanel.landing.notAllowed')}
      </p>
      <p>{t(status.published ? 'studioPanel.landing.live' : 'studioPanel.landing.notLive')}</p>
      <p>{latest ? t('studioPanel.landing.latest', { version: latest.version }) : t('studioPanel.landing.none')}</p>
      {latest ? (
        <iframe
          className="studio-landing-frame"
          title={t('studioPanel.landing.frameTitle')}
          // Never add allow-same-origin: docs/security-model.md.
          sandbox={GAME_LANDING_SANDBOX}
          src={gameLandingPreviewSrc(slug, latest.version, language)}
        />
      ) : null}
      {pageHref ? (
        <a
          className="secondary-btn studio-landing-open"
          href={pageHref}
          onClick={(event) => {
            if (!onNavigate) return;
            event.preventDefault();
            onNavigate(pageHref);
          }}
        >
          <PixelIcon name="eye" size={12} /> {t('studioPanel.landing.open')}
        </a>
      ) : null}
    </section>
  );
}
