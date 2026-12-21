import { useTranslation } from 'react-i18next';
import './home-post-play.css';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from '../../catalog.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { PlayVia } from '../../visitTelemetry.js';
import { localizeGenre } from './catalogGenreLocale.js';

type HomePostPlayStripProps = {
  lastGame: CatalogEntry;
  nextGames: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onDismiss: () => void;
};

// Post-exit strip on home keeping the next-game loop alive.
export function HomePostPlayStrip({ lastGame, nextGames, onPlayGame, onDismiss }: HomePostPlayStripProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const primary = nextGames[0];
  if (!primary) return null;

  return (
    <section className="home-post-play" aria-label={t('catalog.postPlay.keepPlaying', { title: lastGame.title })}>
      <div className="home-post-play-head">
        <div>
          <span className="home-post-play-kicker">{t('catalog.postPlay.upNext')}</span>
          <h3 className="home-post-play-title">{t('catalog.postPlay.keepPlaying', { title: lastGame.title })}</h3>
        </div>
        <div className="home-post-play-head-actions">
          <button
            type="button"
            className="primary-btn home-post-play-next"
            onClick={() => onPlayGame(primary, 'post_game_next')}
          >
            <PixelIcon name="play" size={12} /> {t('catalog.postPlay.playNext', { title: primary.title })}
          </button>
          <button
            type="button"
            className="home-post-play-dismiss"
            onClick={onDismiss}
            aria-label={t('catalog.postPlay.dismiss')}
            title={t('catalog.postPlay.dismiss')}
          >
            <PixelIcon name="close" size={13} />
          </button>
        </div>
      </div>
      <div className="home-post-play-grid">
        {nextGames.slice(0, 4).map((entry, idx) => {
          const shots = entry.media?.screenshots ?? [];
          const shot = shots[defaultScreenshotIndex(shots)];
          const poster = shot ? catalogMediaUrl(entry.slug, shot.file, 320) : undefined;
          return (
            <button
              key={entry.slug}
              type="button"
              className="home-post-play-card"
              onClick={() => onPlayGame(entry, idx === 0 ? 'post_game_next' : 'post_game_similar')}
            >
              <span className="home-post-play-thumb">
                {poster ? (
                  <img src={poster} alt="" loading="lazy" decoding="async" />
                ) : (
                  <span className="home-post-play-thumb-fallback">{entry.title.charAt(0)}</span>
                )}
              </span>
              <span className="home-post-play-card-info">
                <strong>{entry.title}</strong>
                <small>{localizeGenre(entry.genre, locale)}</small>
              </span>
              <span className="home-post-play-go" aria-hidden="true">
                <PixelIcon name="play" size={12} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
