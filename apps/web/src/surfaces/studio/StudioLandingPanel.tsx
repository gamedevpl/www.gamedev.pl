import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GAME_LANDING_SANDBOX, RELEASE_STORES, releaseMarkets, type GameLandingStatus } from '@gamedevpl/contract';
import { fetchLandingStatus, gameLandingPreviewSrc } from '../../landingMessage.js';
import { StudioLandingStats } from './StudioLandingStats.js';
import { StudioStores } from './StudioStores.js';
import { StudioIcon } from './StudioIcon.js';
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
  onOpenBuild,
}: {
  slug: string;
  // Published: the game's address exists, so the preview can open there.
  live: boolean;
  onNavigate?: (path: string) => void;
  onOpenBuild?: () => void;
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

  const published = status.allowed && status.published;
  const created = latest ? Date.parse(latest.createdAt) : NaN;
  const state = !status.allowed ? 'disabled' : published ? 'live' : 'notLive';
  const setup = status.allowed && !latest && !published;

  return (
    <section className="studio-rail-section studio-landing" data-testid="studio-landing-panel">
      <details className="studio-landing-meta" open={setup}>
        <summary>
          <span className="studio-landing-state" data-state={state}>
            {t(`studioPanel.landing.${state}`)}
          </span>
          <span>{t('studioPanel.landing.details')}</span>
        </summary>
        <div className="studio-landing-info">
          {latest && (
            <p>
              {t('studioPanel.landing.version')} <code>{latest.version}</code>
            </p>
          )}
          <p>{t('studioPanel.landing.intro')}</p>
        </div>
      </details>
      {!status.allowed && (
        <div className="studio-landing-next" data-testid="studio-landing-next-steps">
          <p className="studio-landing-warning">{t('studioPanel.landing.notAllowed')}</p>
          <div className="studio-actions">
            {live && status.pagePath && onNavigate ? (
              <button type="button" className="secondary-btn" onClick={() => onNavigate(status.pagePath!)}>
                <StudioIcon name="eye" size={12} /> {t('studioManage.landingOpenGamePage')}
              </button>
            ) : onOpenBuild ? (
              <button type="button" className="secondary-btn" onClick={onOpenBuild}>
                <StudioIcon name="wrench" size={12} /> {t('studioManage.landingGoBuild')}
              </button>
            ) : null}
            {onNavigate ? (
              <button type="button" className="secondary-btn" onClick={() => onNavigate('/contact')}>
                {t('studioManage.landingRequestAccess')}
              </button>
            ) : null}
          </div>
        </div>
      )}
      {latest && (
        <div className="studio-landing-preview">
          <ScaledLandingFrame
            title={t('studioPanel.landing.frameTitle')}
            src={gameLandingPreviewSrc(slug, latest.version, language)}
          />
          <div className="studio-landing-caption">
            <div>
              <strong>{t('studioPanel.landing.latest')}</strong>
              {Number.isFinite(created) && (
                <time dateTime={latest.createdAt}>
                  {new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(created)}
                </time>
              )}
            </div>
            {pageHref && (
              <a
                className="studio-landing-open"
                href={pageHref}
                onClick={(event) => {
                  if (
                    !onNavigate ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  onNavigate(pageHref);
                }}
              >
                <StudioIcon name="eye" size={15} />
                {t('studioPanel.landing.open')}
              </a>
            )}
          </div>
        </div>
      )}
      {published && (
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
          {releaseMarkets
            .filter((market) => status.releaseCounts?.[market] !== undefined)
            .map((market) => (
              <div key={market}>
                {RELEASE_STORES[market]} · {status.releaseCounts?.[market] ?? 0}
              </div>
            ))}
        </div>
      ) : null}
    </section>
  );
}
