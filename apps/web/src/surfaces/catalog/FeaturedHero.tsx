import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './featured-hero.css';
import './featured-spotlight.css';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { Mascot } from '../../Mascot.js';
import { PixelIcon } from '../../PixelIcon.js';
import { creatorPath, gamePath } from '../../core/router.js';
import { useInView } from '../../useInView.js';
import type { PlayVia } from '../../visitTelemetry.js';
import {
  formatLikeCount,
  formatPlayCount,
  formatSessionDuration,
  hasCommunityAuthor,
  inferInputModes,
  isMobilePlayable,
} from './catalogCardMeta.js';
import { localizeGenre } from './catalogGenreLocale.js';
import { similarCatalogEntries } from './catalogSimilarity.js';

export type FeaturedGameProps = {
  entry: CatalogEntry;
  spotlightEntries?: CatalogEntry[];
  allEntries?: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
  moreLikeThis?: CatalogEntry[];
  stats?: GameCommunityStats;
  statsMap?: ReadonlyMap<string, GameCommunityStats>;
  isNewThisWeek?: boolean;
  newThisWeek?: ReadonlySet<string>;
};

function shouldAutoplayVideo(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  const nav = window.navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  return true;
}

function entryPoster(entry: CatalogEntry, width: number): string | undefined {
  const screenshots = entry.media?.screenshots ?? [];
  const selected = screenshots[defaultScreenshotIndex(screenshots)];
  return selected ? catalogMediaUrl(entry.slug, selected.file, width) : undefined;
}

function MoreLikeThisThumb({ entry }: { entry: CatalogEntry }) {
  const posterUrl = entryPoster(entry, 320);
  return (
    <a className="more-like-this-thumb" href={`${gamePath(gamePageHandle(entry), entry.slug)}?via=featured_similar`}>
      <div className="more-like-this-thumb-frame">
        {posterUrl ? (
          <img src={posterUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="more-like-this-thumb-fallback" aria-hidden="true">
            {entry.title.charAt(0)}
          </div>
        )}
      </div>
      <span className="more-like-this-thumb-title">{entry.title}</span>
    </a>
  );
}

// Hand-drawn curved arrow accent from Editorial Canvas direction.
function HandArrowSvg() {
  return (
    <svg className="featured-hand-arrow" viewBox="0 0 42 26" width="38" height="24" fill="none" aria-hidden="true">
      <path d="M3 4 C 10 18, 22 21, 37 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M31 13 L 38 19 L 30 23"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Asymmetric A×C hero: pixel-notched live stage, stickers, staggered collage, mascot.
export function FeaturedGame({
  entry,
  spotlightEntries,
  allEntries = [],
  onPlayGame,
  onPlayTogether,
  moreLikeThis = [],
  stats,
  statsMap,
  isNewThisWeek = false,
  newThisWeek,
}: FeaturedGameProps) {
  const { t, i18n } = useTranslation();
  const language = (i18n.resolvedLanguage ?? i18n.language).toLowerCase().startsWith('pl') ? 'pl' : 'en';

  const spotlight = useMemo(() => {
    if (!spotlightEntries || spotlightEntries.length === 0) return [entry];
    return spotlightEntries.some((item) => item.slug === entry.slug) ? spotlightEntries : [entry, ...spotlightEntries];
  }, [entry, spotlightEntries]);

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [entry.slug]);

  const clampedIndex = activeIndex < spotlight.length ? activeIndex : 0;
  const activeEntry = spotlight[clampedIndex] ?? entry;
  const companionCards = useMemo(
    () => spotlight.filter((item) => item.slug !== activeEntry.slug).slice(0, 3),
    [spotlight, activeEntry.slug],
  );
  const hasCollage = companionCards.length > 0;

  const activeSimilar = useMemo(() => {
    if (activeEntry.slug === entry.slug) return moreLikeThis;
    return allEntries.length > 0 ? similarCatalogEntries(activeEntry, allEntries) : [];
  }, [activeEntry, entry.slug, moreLikeThis, allEntries]);

  const activeStats = statsMap?.get(activeEntry.slug) ?? (activeEntry.slug === entry.slug ? stats : undefined);
  const activeIsNew = newThisWeek
    ? newThisWeek.has(activeEntry.slug)
    : activeEntry.slug === entry.slug && isNewThisWeek;

  const tagline = (activeEntry.tagline?.[language]?.trim() || activeEntry.tagline?.en?.trim() || '').replace(
    /\s+/g,
    ' ',
  );
  const description = tagline.length > 180 ? `${tagline.slice(0, 179).replace(/\s+\S*$/, '')}…` : tagline;
  const videoRef = useRef<HTMLVideoElement>(null);
  const { ref: mediaRef, inView } = useInView<HTMLDivElement>({ rootMargin: '80px 0px', once: false });
  const posterUrl = entryPoster(activeEntry, 960);
  const videoUrl = activeEntry.media?.video ? catalogMediaUrl(activeEntry.slug, activeEntry.media.video) : null;

  const [autoplayWanted, setAutoplayWanted] = useState(() => shouldAutoplayVideo());
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  useEffect(() => {
    setAutoplayWanted(shouldAutoplayVideo());
    setPreviewPlaying(false);
    setVideoReady(false);
  }, [activeEntry.slug]);

  const mountVideo = Boolean(videoUrl && inView && autoplayWanted);

  useEffect(() => {
    if (!mountVideo) {
      setPreviewPlaying(false);
      setVideoReady(false);
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    try {
      void Promise.resolve(video.play()).then(
        () => {
          if (!cancelled) setPreviewPlaying(true);
        },
        () => {
          if (!cancelled) {
            setPreviewPlaying(false);
            setAutoplayWanted(false);
          }
        },
      );
    } catch {
      setPreviewPlaying(false);
      setAutoplayWanted(false);
    }
    return () => {
      cancelled = true;
    };
  }, [mountVideo, videoUrl]);

  function togglePreview() {
    if (!videoUrl) return;
    if (previewPlaying || autoplayWanted) {
      videoRef.current?.pause();
      setAutoplayWanted(false);
      setPreviewPlaying(false);
      return;
    }
    setAutoplayWanted(true);
  }

  function playSurprise() {
    const pool = (allEntries.length > 1 ? allEntries : spotlight).filter((item) => item.slug !== activeEntry.slug);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) onPlayGame(pick, 'featured');
  }

  const inputModes = inferInputModes(activeEntry);
  const mobilePlayable = isMobilePlayable(activeEntry);
  const duration = formatSessionDuration(activeStats);
  const likesCount = formatLikeCount(activeStats?.votesUp);
  const playsCount = formatPlayCount(activeStats?.sessions);
  const showAuthor = hasCommunityAuthor(activeEntry);
  const genreLabel = localizeGenre(activeEntry.genre, language);

  const durationLabel = duration
    ? duration.key === 'underMinute'
      ? t('catalog.durationUnderMinute')
      : duration.key === 'tenPlus'
        ? t('catalog.durationTenPlus')
        : t('catalog.durationMinutes', { count: duration.count })
    : null;

  const inputLabel = inputModes.map((mode) => t(`catalog.input.${mode}`)).join(' · ');

  return (
    <div className="featured-stage-wrap">
      {posterUrl ? <img className="featured-ambient" src={posterUrl} alt="" aria-hidden="true" /> : null}
      <article className={`featured-game${hasCollage ? ' has-spotlight' : ''}`}>
        <div className="featured-stage-shell">
          {genreLabel ? <span className="featured-sticker featured-sticker--genre">{genreLabel}</span> : null}
          <span className="featured-sticker featured-sticker--promise" aria-hidden="true">
            {t('catalog.spotlight.noSignUpSticker')}
          </span>

          <div className="featured-game-stage">
            <div className="featured-game-media" ref={mediaRef}>
              <a
                className="featured-game-hit-area"
                href={`${gamePath(gamePageHandle(activeEntry), activeEntry.slug)}?via=featured`}
                aria-label={`${activeEntry.title} — ${t('catalog.openGame')}`}
              />
              {posterUrl ? (
                <img className="featured-game-poster" src={posterUrl} alt="" loading="eager" decoding="async" />
              ) : null}
              {mountVideo && videoUrl ? (
                <video
                  ref={videoRef}
                  key={activeEntry.slug}
                  className={`featured-game-preview${videoReady ? ' is-ready' : ''}`}
                  src={videoUrl}
                  poster={posterUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-label={t('catalog.previewVideo', { title: activeEntry.title })}
                  onPlaying={() => {
                    setVideoReady(true);
                    setPreviewPlaying(true);
                  }}
                  onPlay={() => setPreviewPlaying(true)}
                  onPause={() => setPreviewPlaying(false)}
                />
              ) : null}
              <div className="featured-game-scrim" aria-hidden="true" />
              {videoUrl && (
                <button
                  type="button"
                  className={`featured-game-preview-toggle${previewPlaying || mountVideo ? ' is-playing' : ''}`}
                  aria-pressed={previewPlaying}
                  aria-label={previewPlaying ? t('catalog.pausePreview') : t('catalog.watchPreview')}
                  onClick={togglePreview}
                >
                  <PixelIcon
                    name={previewPlaying || mountVideo ? 'pause' : 'play'}
                    size={previewPlaying || mountVideo ? 13 : 22}
                  />
                </button>
              )}
            </div>

            <div className="featured-game-body">
              <div className="featured-game-topline">
                <span className="featured-game-kicker">
                  <PixelIcon name="sparkle" size={12} /> {t('catalog.featuredKicker')}
                </span>
                {activeIsNew ? <span className="featured-game-new">{t('catalog.newThisWeek')}</span> : null}
                {spotlight.length > 1 ? (
                  <div className="featured-stage-dots" role="tablist" aria-label={t('catalog.spotlight.aria')}>
                    {spotlight.map((item, idx) => (
                      <button
                        key={item.slug}
                        type="button"
                        role="tab"
                        aria-selected={idx === clampedIndex}
                        aria-label={t('catalog.spotlight.pickGame', { title: item.title })}
                        className={`featured-stage-dot${idx === clampedIndex ? ' is-active' : ''}`}
                        onClick={() => setActiveIndex(idx)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>

              <h2 className="featured-game-title">
                <a
                  className="featured-game-title-link"
                  href={`${gamePath(gamePageHandle(activeEntry), activeEntry.slug)}?via=featured`}
                >
                  {activeEntry.title}
                </a>
              </h2>

              {description && <p className="featured-game-meta">{description}</p>}

              {showAuthor ? (
                <p className="featured-game-author">
                  {activeEntry.creatorHandle ? (
                    <>
                      {t('player.byAuthorPrefix')}
                      <a className="featured-game-author-link" href={creatorPath(activeEntry.creatorHandle)}>
                        {activeEntry.submittedBy}
                      </a>
                    </>
                  ) : (
                    t('player.byAuthor', { author: activeEntry.submittedBy })
                  )}
                </p>
              ) : null}

              <div className="featured-game-facts">
                {inputLabel ? (
                  <span className="featured-fact">
                    <PixelIcon name="gamepad" size={11} /> {inputLabel}
                  </span>
                ) : null}
                {mobilePlayable ? (
                  <span className="featured-fact featured-fact--mobile" title={t('catalog.mobileTooltip')}>
                    <PixelIcon name="phone" size={11} /> {t('catalog.mobileBadge')}
                  </span>
                ) : null}
                {durationLabel ? (
                  <span className="featured-fact">
                    <PixelIcon name="clock" size={11} /> {durationLabel}
                  </span>
                ) : null}
                {activeEntry.multiplayer ? (
                  <span className="featured-fact featured-fact--accent">
                    <PixelIcon name="phone" size={11} />{' '}
                    {t('party.playersBadge', { max: activeEntry.multiplayer.maxPlayers })}
                  </span>
                ) : null}
                {likesCount ? (
                  <span className="featured-fact">
                    <PixelIcon name="thumbUp" size={11} /> {t('catalog.likesCount', { count: likesCount })}
                  </span>
                ) : null}
                {playsCount ? (
                  <span className="featured-fact">
                    <PixelIcon name="play" size={10} /> {t('catalog.playsCount', { count: playsCount })}
                  </span>
                ) : null}
              </div>

              <div className="featured-game-cta-block">
                <div className="featured-hand-note" aria-hidden="true">
                  <span>{t('catalog.spotlight.startRightHere')}</span>
                  <HandArrowSvg />
                </div>
                <div className="featured-game-actions">
                  <button
                    type="button"
                    className="primary-btn featured-play-btn"
                    onClick={() => onPlayGame(activeEntry, 'featured')}
                  >
                    <PixelIcon name="play" size={15} /> {t('catalog.play')}
                  </button>
                  {activeEntry.multiplayer ? (
                    <button
                      type="button"
                      className="secondary-btn inline-btn party-btn featured-secondary-btn"
                      onClick={() => onPlayTogether(activeEntry, 'featured')}
                    >
                      <PixelIcon name="phone" size={13} /> {t('party.playTogether')}
                    </button>
                  ) : allEntries.length > 1 ? (
                    <button type="button" className="secondary-btn featured-secondary-btn" onClick={playSurprise}>
                      <PixelIcon name="sparkle" size={13} /> {t('catalog.spotlight.surpriseMe')}
                    </button>
                  ) : null}
                </div>
                <p className="featured-game-promise">
                  <PixelIcon name="bolt" size={11} /> {t('catalog.noInstallNoSignUp')}
                </p>
              </div>

              {activeSimilar.length > 0 ? (
                <div className="more-like-this">
                  <div className="more-like-this-label">{t('catalog.moreLikeThis')}</div>
                  <div className="more-like-this-thumbs">
                    {activeSimilar.slice(0, 3).map((similar) => (
                      <MoreLikeThisThumb key={similar.slug} entry={similar} />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {hasCollage ? (
          <aside className="featured-collage" aria-label={t('catalog.spotlight.aria')}>
            {companionCards[0] ? (
              <div className="featured-collage-top-wrap">
                <span className="featured-collage-mascot" aria-hidden="true">
                  <span className="featured-collage-bang">!</span>
                  <Mascot emotion="happy" size={48} />
                </span>
                <button
                  type="button"
                  className="featured-collage-card featured-collage-top"
                  onClick={() => onPlayGame(companionCards[0]!, 'featured')}
                >
                  {entryPoster(companionCards[0], 640) ? (
                    <img src={entryPoster(companionCards[0], 640)} alt="" loading="eager" decoding="async" />
                  ) : null}
                  <span className="featured-collage-scrim" aria-hidden="true" />
                  <span className="featured-collage-copy">
                    <span className="featured-collage-genre">{localizeGenre(companionCards[0].genre, language)}</span>
                    <strong className="featured-collage-title">{companionCards[0].title}</strong>
                  </span>
                  <span className="featured-collage-play" aria-hidden="true">
                    <PixelIcon name="play" size={13} />
                  </span>
                </button>
              </div>
            ) : null}

            {companionCards.length > 1 ? (
              <div className="featured-collage-bottom">
                {companionCards.slice(1, 3).map((card, idx) => {
                  const isTilted = idx === 0;
                  const cardGenre = localizeGenre(card.genre, language);
                  const stickerLabel = isTilted
                    ? newThisWeek?.has(card.slug)
                      ? t('catalog.newBadge')
                      : t('catalog.spotlight.trySticker')
                    : card.multiplayer
                      ? t('catalog.spotlight.partySticker', { max: card.multiplayer.maxPlayers })
                      : null;
                  return (
                    <div key={card.slug} className={`featured-collage-slot${isTilted ? ' is-tilted' : ''}`}>
                      {stickerLabel ? (
                        <span
                          className={`featured-sticker ${isTilted ? 'featured-sticker--coral' : 'featured-sticker--party'}`}
                          aria-hidden="true"
                        >
                          {stickerLabel}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className="featured-collage-card"
                        onClick={() => onPlayGame(card, 'featured')}
                      >
                        {entryPoster(card, 480) ? (
                          <img src={entryPoster(card, 480)} alt="" loading="eager" decoding="async" />
                        ) : null}
                        <span className="featured-collage-scrim" aria-hidden="true" />
                        <span className="featured-collage-copy">
                          {cardGenre ? <span className="featured-collage-genre">{cardGenre}</span> : null}
                          <strong className="featured-collage-title">{card.title}</strong>
                        </span>
                        <span className="featured-collage-play" aria-hidden="true">
                          <PixelIcon name="play" size={12} />
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </aside>
        ) : null}
      </article>
    </div>
  );
}
