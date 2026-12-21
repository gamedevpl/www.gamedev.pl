import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_LANDING_SANDBOX, RELEASE_STORES, upcomingStores, type GameLandingStatus } from '@gamedevpl/contract';
import { fetchLandingStatus, gameLandingPreviewSrc } from '../../landingMessage.js';
import { StudioLandingStats } from './StudioLandingStats.js';
import { StudioStores } from './StudioStores.js';
import { PixelIcon } from '../../PixelIcon.js';
import './studio-landing.css';

// Thumbnail: laid out at laptop size, then scaled down.
const FRAME_WIDTH = 1280;
const FRAME_HEIGHT = 800;

function ScaledLandingFrame({ src, title }: { src: string; title: string }): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const sync = () => {
      if (element.clientWidth > 0) setScale(element.clientWidth / FRAME_WIDTH);
    };
    sync();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, []);
  return (
    <div ref={box} className="studio-landing-thumb">
      <iframe
        className="studio-landing-frame"
        title={title}
        // Never add allow-same-origin: docs/security-model.md.
        sandbox={GAME_LANDING_SANDBOX}
        src={src}
        width={FRAME_WIDTH}
        height={FRAME_HEIGHT}
        tabIndex={-1}
        style={{ transform: `scale(${scale})` }}
      />
    </div>
  );
}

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
  // Owner's address; an editor's handle would be wrong.
  const pageHref =
    latest && live && status.pagePath
      ? `${status.pagePath}?landing=preview&version=${encodeURIComponent(latest.version)}`
      : null;

  return (
    <section className="studio-rail-section studio-landing" data-testid="studio-landing-panel">
      <p className="studio-landing-intro">{t('studioPanel.landing.intro')}</p>
      <p className={status.allowed ? 'studio-landing-allowed' : 'studio-landing-blocked'}>
        {t(status.allowed ? 'studioPanel.landing.allowed' : 'studioPanel.landing.notAllowed')}
      </p>
      <p>{t(status.published ? 'studioPanel.landing.live' : 'studioPanel.landing.notLive')}</p>
      <p>{latest ? t('studioPanel.landing.latest', { version: latest.version }) : t('studioPanel.landing.none')}</p>
      {status.allowed && status.published && (
        <StudioLandingStats
          key={'stats-' + slug}
          canManage={status.canManageStores === true}
          slug={slug}
          path={status.pagePath ?? '/games/' + encodeURIComponent(slug)}
        />
      )}
      {status.listings ? (
        <StudioStores key={slug} slug={slug} status={status} onChange={setStatus} />
      ) : status.releaseCounts ? (
        <div>
          <strong>{t('release.counts')}</strong>
          {upcomingStores(slug).map((market) => (
            <div key={market}>
              {RELEASE_STORES[market]} · {status.releaseCounts?.[market] ?? 0}
            </div>
          ))}
        </div>
      ) : null}
      {latest ? (
        <ScaledLandingFrame
          title={t('studioPanel.landing.frameTitle')}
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
