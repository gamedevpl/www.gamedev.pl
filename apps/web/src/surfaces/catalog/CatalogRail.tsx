import { inputLabelForCard } from './inputLabelForCard.js';
import { PlayPoster } from './PlayPoster.js';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './catalog-rail.css';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { isCatalogScrolling, whenCatalogScrollIdle } from './catalogScrollIdle.js';
import { PixelIcon } from '../../PixelIcon.js';
import { creatorPath, gamePath } from '../../core/router.js';
import { useInView } from '../../useInView.js';
import type { PlayVia } from '../../visitTelemetry.js';
import {
  formatLikeCount,
  formatPlayCount,
  formatSessionDuration,
  hasCommunityAuthor,
  isMobilePlayable,
} from './catalogCardMeta.js';
import { localizeGenre } from './catalogGenreLocale.js';

export { FeaturedGame, type FeaturedGameProps } from './FeaturedHero.js';

// Rail length before it scrolls, same for every rail.
export const RAIL_CARD_LIMIT = 12;

// Same dwell delay as CatalogCard, to skip arming during scroll sweeps.
const RAIL_HOVER_INTENT_MS = 240;

function RailCard({
  entry,
  via,
  stats,
  isNewThisWeek = false,
  onPlayGame,
  onPlayTogether,
}: {
  entry: CatalogEntry;
  via: PlayVia;
  stats?: GameCommunityStats;
  isNewThisWeek?: boolean;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  // Only the party rail passes this — other rails stay single-CTA.
  onPlayTogether?: (game: CatalogEntry, via?: PlayVia) => void;
}) {
  const { t, i18n } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const hoveringRef = useRef(false);
  const cancelIdleWaitRef = useRef<(() => void) | null>(null);
  const [previewArmed, setPreviewArmed] = useState(false);
  // Unloads off-screen, same as the grid — rails hold a dozen cards.
  const { ref: mediaRef, inView } = useInView<HTMLDivElement>({ rootMargin: '200px 0px', once: false });
  const screenshots = entry.media?.screenshots ?? [];
  const selected = screenshots[defaultScreenshotIndex(screenshots)];
  const posterUrl = selected ? catalogMediaUrl(entry.slug, selected.file, 320) : undefined;
  const hasVideo = Boolean(entry.media?.video);
  const videoUrl =
    hasVideo && inView && previewArmed && entry.media?.video ? catalogMediaUrl(entry.slug, entry.media.video) : null;

  useEffect(() => {
    if (inView) return;
    clearHoverIntent();
    hoveringRef.current = false;
    setPreviewArmed(false);
  }, [inView]);

  useEffect(() => {
    if (!videoUrl) return;
    void Promise.resolve(videoRef.current?.play()).catch(() => {});
  }, [videoUrl]);

  useEffect(
    () => () => {
      clearHoverIntent();
      hoveringRef.current = false;
    },
    [],
  );

  function clearHoverIntent() {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    cancelIdleWaitRef.current?.();
    cancelIdleWaitRef.current = null;
  }

  // Same idle wait as CatalogCard — a sliding rail must not arm this.
  function armFromHoverIntent() {
    if (!hoveringRef.current) return;
    if (isCatalogScrolling()) {
      cancelIdleWaitRef.current?.();
      cancelIdleWaitRef.current = whenCatalogScrollIdle(() => {
        cancelIdleWaitRef.current = null;
        armFromHoverIntent();
      });
      return;
    }
    setPreviewArmed(true);
  }

  function scheduleArm() {
    clearHoverIntent();
    hoveringRef.current = true;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      armFromHoverIntent();
    }, RAIL_HOVER_INTENT_MS);
  }

  function disarm() {
    hoveringRef.current = false;
    clearHoverIntent();
    setPreviewArmed(false);
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }

  // Touch-only tap target (CSS-gated) — hover never fires on a finger.
  function toggleTap() {
    if (previewArmed) {
      disarm();
      return;
    }
    clearHoverIntent();
    setPreviewArmed(true);
  }

  const inputLabel = inputLabelForCard(entry, t);
  const mobilePlayable = isMobilePlayable(entry);
  const duration = formatSessionDuration(stats);
  const durationLabel = duration
    ? duration.key === 'underMinute'
      ? t('catalog.durationUnderMinute')
      : duration.key === 'tenPlus'
        ? t('catalog.durationTenPlus')
        : t('catalog.durationMinutes', { count: duration.count })
    : null;
  const likesCount = formatLikeCount(stats?.votesUp);
  const playsCount = formatPlayCount(stats?.sessions);
  const showAuthor = hasCommunityAuthor(entry);
  const genreLabel = localizeGenre(entry.genre, i18n.resolvedLanguage ?? i18n.language);

  return (
    <article className="rail-card">
      <div
        ref={mediaRef}
        className="rail-card-media"
        tabIndex={hasVideo ? 0 : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse' && hasVideo) scheduleArm();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') disarm();
        }}
        onFocus={(event) => {
          if (event.target === event.currentTarget && hasVideo) setPreviewArmed(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) disarm();
        }}
      >
        <PlayPoster className="rail-card-poster-play" entry={entry} via={via} onPlay={onPlayGame} />
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            poster={posterUrl}
            muted
            loop
            playsInline
            preload="auto"
            aria-hidden="true"
          />
        ) : posterUrl ? (
          <img src={posterUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="rail-card-fallback" aria-hidden="true">
            <span>{entry.title.charAt(0)}</span>
          </div>
        )}
        {isNewThisWeek ? <span className="rail-card-new">{t('catalog.newBadge')}</span> : null}
        <span className="rail-card-genre">{genreLabel}</span>
        {(entry.multiplayer || mobilePlayable || entry.sensing) && (
          <div className="rail-card-capabilities">
            {entry.multiplayer ? (
              <span className="rail-card-party-badge">
                <PixelIcon name="phone" size={10} /> {t('party.playersBadge', { max: entry.multiplayer.maxPlayers })}
              </span>
            ) : null}
            {mobilePlayable && !entry.multiplayer ? (
              <span className="rail-card-mobile-badge" title={t('catalog.mobileTooltip')}>
                <PixelIcon name="phone" size={10} /> {t('catalog.mobileBadge')}
              </span>
            ) : null}
            {entry.sensing === 'tilt' ? (
              <span className="rail-card-party-badge" title={t('catalog.tiltTooltip')}>
                {t('catalog.tiltBadge')}
              </span>
            ) : null}
            {entry.sensing === 'backdrop' ? (
              <span className="rail-card-party-badge" title={t('catalog.cameraTooltip')}>
                {t('catalog.cameraBadge')}
              </span>
            ) : null}
          </div>
        )}
        {hasVideo && (
          <button
            type="button"
            className="rail-card-preview-toggle"
            aria-pressed={previewArmed}
            aria-label={previewArmed ? t('catalog.pausePreview') : t('catalog.watchPreview')}
            onClick={toggleTap}
          >
            <PixelIcon name={previewArmed ? 'pause' : 'play'} size={12} />
          </button>
        )}
      </div>
      <div className="rail-card-body">
        <div className="rail-card-head-row">
          <div className="rail-card-copy">
            <h4 className="rail-card-title" title={entry.title}>
              <a
                className="rail-card-hit-area"
                href={`${gamePath(gamePageHandle(entry), entry.slug)}?via=${via}`}
                aria-label={`${entry.title} — ${t('catalog.openGame')}`}
              >
                {entry.title}
              </a>
            </h4>
            {showAuthor ? (
              <p className="rail-card-author">
                {entry.creatorHandle ? (
                  <a href={creatorPath(entry.creatorHandle)}>@{entry.creatorHandle}</a>
                ) : (
                  entry.submittedBy
                )}
              </p>
            ) : null}
            {inputLabel || durationLabel || likesCount || playsCount ? (
              <div className="rail-card-meta">
                {inputLabel ? <span className="rail-card-meta-item">{inputLabel}</span> : null}
                {durationLabel ? (
                  <span className="rail-card-meta-item">
                    <PixelIcon name="clock" size={10} /> {durationLabel}
                  </span>
                ) : null}
                {likesCount ? (
                  <span className="rail-card-meta-item rail-card-meta-item--proof">
                    <PixelIcon name="thumbUp" size={10} /> {likesCount}
                  </span>
                ) : playsCount ? (
                  <span className="rail-card-meta-item rail-card-meta-item--proof">
                    {t('catalog.playsCount', { count: playsCount })}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="rail-card-actions">
            <button
              type="button"
              className="primary-btn rail-card-play"
              onClick={() => onPlayGame(entry, via)}
              aria-label={`${t('catalog.play')} — ${entry.title}`}
              title={t('catalog.play')}
            >
              <PixelIcon name="play" size={12} />
            </button>
            {entry.multiplayer && onPlayTogether && (
              <button
                type="button"
                className="secondary-btn rail-card-party"
                onClick={() => onPlayTogether(entry, via)}
                aria-label={t('party.playTogether')}
                title={t('party.playTogether')}
              >
                <PixelIcon name="phone" size={13} />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

type CatalogRailProps = {
  heading: string;
  entries: CatalogEntry[];
  via: PlayVia;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  // Only the party rail passes this — other rails stay single-CTA.
  onPlayTogether?: (game: CatalogEntry, via?: PlayVia) => void;
  headingAside?: string;
  onSeeAll?: () => void;
  id?: string;
  statsMap?: ReadonlyMap<string, GameCommunityStats>;
  newThisWeek?: ReadonlySet<string>;
};

// Hides itself when empty — no empty-rail state to design.
export function CatalogRail({
  heading,
  entries,
  via,
  onPlayGame,
  onPlayTogether,
  headingAside,
  onSeeAll,
  id,
  statsMap,
  newThisWeek,
}: CatalogRailProps) {
  const { t } = useTranslation();
  if (entries.length === 0) return null;
  return (
    <section id={id} className="catalog-rail-section">
      <div className="catalog-rail-head">
        <h3 className="catalog-rail-heading">{heading}</h3>
        {headingAside ? <span className="catalog-rail-aside">{headingAside}</span> : null}
        {onSeeAll ? (
          <button type="button" className="catalog-rail-see-all" onClick={onSeeAll}>
            {t('catalog.seeAll')} &rarr;
          </button>
        ) : null}
      </div>
      <div className="catalog-rail-track">
        {entries.map((entry) => (
          <RailCard
            key={entry.slug}
            entry={entry}
            via={via}
            stats={statsMap?.get(entry.slug)}
            isNewThisWeek={newThisWeek?.has(entry.slug)}
            onPlayGame={onPlayGame}
            onPlayTogether={onPlayTogether}
          />
        ))}
      </div>
    </section>
  );
}
