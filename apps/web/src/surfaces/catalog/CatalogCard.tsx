import { inputLabelForCard } from './inputLabelForCard.js';
import { PlayPoster } from './PlayPoster.js';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { isCatalogScrolling, whenCatalogScrollIdle } from './catalogScrollIdle.js';
import { PixelIcon } from '../../PixelIcon.js';
import { creatorPath, gamePath } from '../../core/router.js';
import { useInView } from '../../useInView.js';
import {
  formatLikeCount,
  formatPlayCount,
  formatSessionDuration,
  hasCommunityAuthor,
  isMobilePlayable,
} from './catalogCardMeta.js';
import { localizeGenre } from './catalogGenreLocale.js';

// Grid card for the catalog: poster, hover preview, badges, play CTAs.

function humanizeMoment(name: string): string {
  return name
    .split('-')
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

// Hover must dwell this long before moments load or video arms.
const HOVER_INTENT_MS = 240;

export function CatalogCard({
  entry,
  isYours = false,
  stats,
  isNewThisWeek = false,
  onPlayGame,
  onPlayTogether,
}: {
  entry: CatalogEntry;
  isYours?: boolean;
  stats?: GameCommunityStats;
  isNewThisWeek?: boolean;
  onPlayGame: (game: CatalogEntry) => void;
  onPlayTogether: (game: CatalogEntry) => void;
}) {
  const { t, i18n } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const hoveringRef = useRef(false);
  const cancelIdleWaitRef = useRef<(() => void) | null>(null);
  // Video and moments arm only on deliberate engage; leaving view unloads.
  const { ref: mediaRef, inView } = useInView<HTMLDivElement>({ rootMargin: '80px 0px', once: false });
  const screenshots = entry.media?.screenshots ?? [];
  const [selectedScreenshot, setSelectedScreenshot] = useState(() => defaultScreenshotIndex(screenshots));
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [isPreviewPinned, setIsPreviewPinned] = useState(false);
  const [videoArmed, setVideoArmed] = useState(false);
  const [extrasOpen, setExtrasOpen] = useState(false);
  const selected = screenshots[selectedScreenshot] ?? screenshots[0];
  // 640px poster: roughly 2x the drawn card box, cheap to decode.
  const posterUrl = selected && inView ? catalogMediaUrl(entry.slug, selected.file, 640) : undefined;
  const hasVideo = Boolean(entry.media?.video);
  const hasMoments = screenshots.length > 1;
  const videoUrl =
    hasVideo && inView && videoArmed && entry.media?.video ? catalogMediaUrl(entry.slug, entry.media.video) : null;
  const showMoments = extrasOpen && inView && hasMoments;

  useEffect(() => {
    if (inView) return;
    hoveringRef.current = false;
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    cancelIdleWaitRef.current?.();
    cancelIdleWaitRef.current = null;
    setExtrasOpen(false);
    setVideoArmed(false);
    setIsPreviewPlaying(false);
    setIsPreviewPinned(false);
  }, [inView]);

  useEffect(() => {
    if (!videoUrl) return;
    const video = videoRef.current;
    if (!video) return;
    try {
      void Promise.resolve(video.play()).then(
        () => setIsPreviewPlaying(true),
        () => setIsPreviewPlaying(false),
      );
    } catch {
      setIsPreviewPlaying(false);
    }
  }, [videoUrl]);

  useEffect(
    () => () => {
      hoveringRef.current = false;
      if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current);
      cancelIdleWaitRef.current?.();
      cancelIdleWaitRef.current = null;
    },
    [],
  );

  function armPreview() {
    setVideoArmed(true);
    const video = videoRef.current;
    if (!video?.src) return;
    try {
      void Promise.resolve(video.play()).then(
        () => setIsPreviewPlaying(true),
        () => setIsPreviewPlaying(false),
      );
    } catch {
      setIsPreviewPlaying(false);
    }
  }

  function stopPreview() {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    setVideoArmed(false);
    setIsPreviewPlaying(false);
  }

  function pausePreview() {
    const video = videoRef.current;
    if (video) video.pause();
    setIsPreviewPlaying(false);
  }

  function clearHoverIntent() {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    cancelIdleWaitRef.current?.();
    cancelIdleWaitRef.current = null;
  }

  // Open moments and arm video once the pointer is idle.
  function armExtrasFromHover() {
    if (!hoveringRef.current) return;
    if (isCatalogScrolling()) {
      // Inertial scroll parks the cursor; wait for idle, keep the intent.
      cancelIdleWaitRef.current?.();
      cancelIdleWaitRef.current = whenCatalogScrollIdle(() => {
        cancelIdleWaitRef.current = null;
        armExtrasFromHover();
      });
      return;
    }
    setExtrasOpen(true);
    if (hasVideo) armPreview();
  }

  function scheduleHoverIntent() {
    clearHoverIntent();
    hoveringRef.current = true;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      armExtrasFromHover();
    }, HOVER_INTENT_MS);
  }

  function endHoverIntent() {
    hoveringRef.current = false;
    clearHoverIntent();
    if (isPreviewPinned) return;
    setExtrasOpen(false);
    stopPreview();
  }

  function togglePreview() {
    hoveringRef.current = false;
    clearHoverIntent();
    if (isPreviewPlaying) {
      setIsPreviewPinned(false);
      pausePreview();
    } else {
      setExtrasOpen(true);
      setIsPreviewPinned(true);
      armPreview();
    }
  }

  // Video-less cards pin or unpin the moment strip explicitly.
  function toggleMoments() {
    hoveringRef.current = false;
    clearHoverIntent();
    if (extrasOpen) {
      setIsPreviewPinned(false);
      setExtrasOpen(false);
    } else {
      setExtrasOpen(true);
      setIsPreviewPinned(true);
    }
  }

  function selectScreenshot(index: number) {
    setSelectedScreenshot(index);
    setIsPreviewPinned(false);
    stopPreview();
  }

  const showAuthor = hasCommunityAuthor(entry);
  const hasContributors = Boolean(entry.contributorHandles && entry.contributorHandles.length > 0);
  const mobilePlayable = isMobilePlayable(entry);
  const inputLabel = inputLabelForCard(entry, t);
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
  const genreLabel = localizeGenre(entry.genre, i18n.resolvedLanguage ?? i18n.language);

  return (
    <article className="catalog-card">
      <div
        ref={mediaRef}
        className="catalog-media"
        tabIndex={hasVideo || hasMoments ? 0 : undefined}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') scheduleHoverIntent();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') endHoverIntent();
        }}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) return;
          setExtrasOpen(true);
          if (hasVideo) armPreview();
        }}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return;
          hoveringRef.current = false;
          clearHoverIntent();
          setIsPreviewPinned(false);
          setExtrasOpen(false);
          stopPreview();
        }}
      >
        <PlayPoster className="catalog-card-poster-play" entry={entry} via="grid" onPlay={onPlayGame} />
        {videoUrl ? (
          <video
            ref={videoRef}
            className="catalog-preview"
            src={videoUrl}
            poster={posterUrl}
            muted
            loop
            playsInline
            preload="auto"
            aria-label={t('catalog.previewVideo', { title: entry.title })}
            onPlay={() => setIsPreviewPlaying(true)}
            onPause={() => setIsPreviewPlaying(false)}
          />
        ) : posterUrl ? (
          <img
            className="catalog-preview"
            src={posterUrl}
            alt={t('catalog.previewImage', { title: entry.title })}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="catalog-preview-fallback" aria-hidden="true">
            <span>{entry.title.charAt(0)}</span>
            <small>{genreLabel}</small>
          </div>
        )}

        {
          // Both badges anchor one corner, so they stack instead of overlapping.
        }
        <div className="catalog-badges-top-left">
          {hasVideo && (
            <button
              type="button"
              className="preview-toggle preview-toggle--video"
              aria-pressed={isPreviewPlaying}
              aria-label={isPreviewPlaying ? t('catalog.pausePreview') : t('catalog.watchPreview')}
              title={isPreviewPlaying ? t('catalog.pausePreview') : t('catalog.watchPreview')}
              disabled={!inView}
              onClick={togglePreview}
            >
              <PixelIcon name={isPreviewPlaying ? 'pause' : 'play'} size={12} />
              <span className="btn-label">
                {isPreviewPlaying ? t('catalog.pausePreview') : t('catalog.watchPreview')}
              </span>
            </button>
          )}

          {!hasVideo && hasMoments && (
            <button
              type="button"
              className="preview-toggle"
              aria-pressed={extrasOpen}
              aria-label={extrasOpen ? t('catalog.hideMoments') : t('catalog.showMoments')}
              title={extrasOpen ? t('catalog.hideMoments') : t('catalog.showMoments')}
              disabled={!inView}
              onClick={toggleMoments}
            >
              <PixelIcon name="image" size={12} />
              <span className="btn-label">{extrasOpen ? t('catalog.hideMoments') : t('catalog.showMoments')}</span>
            </button>
          )}

          {entry.touch === 'none' && (
            <span className="touch-warning-pill" title={t('catalog.keyboardOnlyTooltip')}>
              <PixelIcon name="gamepad" size={10} /> {t('catalog.keyboardOnly')}
            </span>
          )}

          {isNewThisWeek ? <span className="new-pill">{t('catalog.newBadge')}</span> : null}

          {isYours ? (
            <span className="yours-pill" title={t('catalog.yoursBadge')}>
              <PixelIcon name="user" size={10} /> {t('catalog.yoursBadge')}
            </span>
          ) : null}
        </div>

        <span className="genre-pill">{genreLabel}</span>

        {showMoments && (
          <div className="catalog-moments" aria-label={t('catalog.gameMoments', { title: entry.title })}>
            {screenshots.slice(0, 4).map((screenshot, index) => (
              <button
                key={screenshot.file}
                type="button"
                className={index === selectedScreenshot ? 'catalog-moment is-selected' : 'catalog-moment'}
                aria-label={t('catalog.viewMoment', { moment: humanizeMoment(screenshot.name), title: entry.title })}
                aria-pressed={index === selectedScreenshot}
                onClick={() => selectScreenshot(index)}
              >
                <img src={catalogMediaUrl(entry.slug, screenshot.file, 96)} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}

        {
          // Title, author, capabilities and CTAs sit over the preview.
        }
        <div className="catalog-overlay">
          <div className="card-copy">
            <h3 className="card-title" title={entry.title}>
              <a
                className="catalog-card-hit-area"
                href={gamePath(gamePageHandle(entry), entry.slug)}
                aria-label={`${entry.title} — ${t('catalog.openGame')}`}
              >
                {entry.title}
              </a>
            </h3>
            {showAuthor || hasContributors ? (
              <p className="card-author">
                {showAuthor ? (
                  entry.creatorHandle ? (
                    <>
                      {t('player.byAuthorPrefix')}
                      <a className="card-author-link" href={creatorPath(entry.creatorHandle)}>
                        {entry.submittedBy}
                      </a>
                    </>
                  ) : (
                    t('player.byAuthor', { author: entry.submittedBy })
                  )
                ) : null}
                {hasContributors ? (
                  <span className="card-contributors">
                    {showAuthor ? ' · ' : null}
                    {t('catalog.withContributions')}{' '}
                    {entry.contributorHandles!.map((handle, index) => (
                      <span key={handle}>
                        {index > 0 ? ', ' : null}
                        <a className="card-author-link" href={creatorPath(handle)}>
                          @{handle}
                        </a>
                      </span>
                    ))}
                  </span>
                ) : null}
              </p>
            ) : null}
            <div className="card-capabilities">
              {entry.multiplayer && (
                <span className="card-party-badge">
                  <PixelIcon name="phone" size={10} /> {t('party.playersBadge', { max: entry.multiplayer.maxPlayers })}
                </span>
              )}
              {mobilePlayable && !entry.multiplayer && (
                <span className="card-meta-badge card-meta-badge--mobile" title={t('catalog.mobileTooltip')}>
                  <PixelIcon name="phone" size={10} /> {t('catalog.mobileBadge')}
                </span>
              )}
              {inputLabel ? <span className="card-meta-badge">{inputLabel}</span> : null}
              {durationLabel ? (
                <span className="card-meta-badge">
                  <PixelIcon name="clock" size={10} /> {durationLabel}
                </span>
              ) : null}
              {likesCount ? (
                <span className="card-meta-badge">
                  <PixelIcon name="thumbUp" size={10} /> {likesCount}
                </span>
              ) : playsCount ? (
                <span className="card-meta-badge">{t('catalog.playsCount', { count: playsCount })}</span>
              ) : null}
              {entry.saves === 'player' && (
                <span className="card-saves-badge" title={t('catalog.savesBadge')}>
                  <PixelIcon name="clock" size={10} /> {t('catalog.savesBadge')}
                </span>
              )}
              {entry.world === 'shared' && (
                <span className="card-world-badge" title={t('catalog.worldBadge')}>
                  <PixelIcon name="star" size={10} /> {t('catalog.worldBadge')}
                </span>
              )}
              {entry.sensing === 'tilt' && (
                <span className="card-party-badge" title={t('catalog.tiltTooltip')}>
                  <PixelIcon name="phone" size={10} /> {t('catalog.tiltBadge')}
                </span>
              )}
              {entry.sensing === 'backdrop' && (
                <span className="card-party-badge" title={t('catalog.cameraTooltip')}>
                  <PixelIcon name="phone" size={10} /> {t('catalog.cameraBadge')}
                </span>
              )}
            </div>
          </div>
          <div className="card-actions">
            <button type="button" className="primary-btn" onClick={() => onPlayGame(entry)}>
              <PixelIcon name="play" size={13} /> {t('catalog.play')}
            </button>
            {entry.multiplayer && (
              <button
                type="button"
                className="secondary-btn party-btn card-party-action"
                title={t('party.playTogether')}
                aria-label={t('party.playTogether')}
                onClick={() => onPlayTogether(entry)}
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
