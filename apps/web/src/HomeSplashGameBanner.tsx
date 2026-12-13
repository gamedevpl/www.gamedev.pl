import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { playPath } from './core/router.js';
import { Mascot } from './Mascot.js';
import { PixelIcon } from './PixelIcon.js';
import './HomeSplashGameBanner.css';

type HomeSplashGameBannerProps = {
  slug?: string;
  onOpen: (path: string) => void;
};

// Home banner inviting beta users into the splash plaything.
export function HomeSplashGameBanner({ slug, onOpen }: HomeSplashGameBannerProps) {
  const { t } = useTranslation();
  const { splashGameSlug } = useAuth();
  const activeSlug = slug ?? splashGameSlug;
  if (!activeSlug) return null;
  const href = playPath(activeSlug);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen(href);
  };

  return (
    <aside className="home-plaything-banner" aria-label={t('homeSplashBanner.title')}>
      <a className="home-plaything-banner__link" href={href} onClick={handleClick}>
        <span className="home-plaything-banner__icon" aria-hidden="true">
          <Mascot emotion="wave" size={38} />
        </span>
        <span className="home-plaything-banner__copy">
          <strong className="home-plaything-banner__title">{t('homeSplashBanner.title')}</strong>
          <span className="home-plaything-banner__sub">{t('homeSplashBanner.sub')}</span>
        </span>
        <span className="home-plaything-banner__cta">
          <PixelIcon name="play" size={13} />
          <span>{t('homeSplashBanner.cta')}</span>
        </span>
      </a>
    </aside>
  );
}
