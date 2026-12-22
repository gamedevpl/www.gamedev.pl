import { useTranslation } from 'react-i18next';
import './theater-up-next.css';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from './catalog.js';
import { PixelIcon } from './PixelIcon.js';
import type { PlayVia } from './visitTelemetry.js';

type TheaterUpNextProps = {
  nextGames: CatalogEntry[];
  onPlayNext: (game: CatalogEntry, via?: PlayVia) => void;
  onDismiss: () => void;
};

export function TheaterNextAction({
  nextGame,
  onPlayNext,
  variant,
}: {
  nextGame: CatalogEntry | null;
  onPlayNext?: (game: CatalogEntry, via?: PlayVia) => void;
  variant: 'bar' | 'menu';
}) {
  const { t } = useTranslation();
  if (!nextGame || !onPlayNext) return null;
  const label = t('catalog.postPlay.playNext', { title: nextGame.title });
  if (variant === 'menu') {
    return (
      <button
        type="button"
        className="theater-menu-item theater-mobile-chrome"
        role="menuitem"
        onClick={() => onPlayNext(nextGame, 'post_game_next')}
      >
        <PixelIcon name="arrowRight" size={13} />
        <span className="btn-label">{label}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className="secondary-btn theater-next-btn theater-desktop-chrome"
      onClick={() => onPlayNext(nextGame, 'post_game_next')}
      title={label}
      aria-label={label}
    >
      <PixelIcon name="arrowRight" size={13} />
      <span className="btn-label">{t('catalog.postPlay.nextGame')}</span>
    </button>
  );
}

// Non-blocking post-round dock with next and similar games.
export function TheaterUpNext({ nextGames, onPlayNext, onDismiss }: TheaterUpNextProps) {
  const { t } = useTranslation();
  const primary = nextGames[0];
  if (!primary) return null;
  const more = nextGames.slice(1, 4);

  return (
    <aside className="theater-up-next" aria-label={t('catalog.postPlay.upNext')}>
      <div className="theater-up-next-head">
        <span className="theater-up-next-label">
          <PixelIcon name="play" size={11} /> {t('catalog.postPlay.upNext')}
        </span>
        <button
          type="button"
          className="theater-up-next-dismiss"
          onClick={onDismiss}
          aria-label={t('catalog.postPlay.dismiss')}
          title={t('catalog.postPlay.dismiss')}
        >
          <PixelIcon name="close" size={12} />
        </button>
      </div>
      <div className="theater-up-next-row">
        <button
          type="button"
          className="primary-btn theater-up-next-primary"
          onClick={() => onPlayNext(primary, 'post_game_next')}
        >
          <PixelIcon name="play" size={13} />
          <span>{t('catalog.postPlay.playNext', { title: primary.title })}</span>
        </button>
        {more.length > 0 ? (
          <div className="theater-up-next-more" role="group" aria-label={t('catalog.moreLikeThis')}>
            {more.map((entry) => {
              const shots = entry.media?.screenshots ?? [];
              const shot = shots[defaultScreenshotIndex(shots)];
              const poster = shot ? catalogMediaUrl(entry.slug, shot.file, 320) : undefined;
              return (
                <button
                  key={entry.slug}
                  type="button"
                  className="theater-up-next-tile"
                  onClick={() => onPlayNext(entry, 'post_game_similar')}
                >
                  {poster ? (
                    <img src={poster} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span className="theater-up-next-tile-fallback" aria-hidden="true">
                      {entry.title.charAt(0)}
                    </span>
                  )}
                  <span className="theater-up-next-tile-title">{entry.title}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
