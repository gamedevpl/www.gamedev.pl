import { useTranslation } from 'react-i18next';
import './theater-next-action.css';
import type { CatalogEntry } from './catalog.js';
import { PixelIcon } from './PixelIcon.js';
import type { PlayVia } from './visitTelemetry.js';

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
