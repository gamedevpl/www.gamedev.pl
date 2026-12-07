import { useTranslation } from 'react-i18next';
import { splashTikTokUrl, splashXUrl, splashYouTubeUrl } from './gameVideos.js';
import { PROJECTS_URL } from './github.js';

export function SplashFooter() {
  const { t } = useTranslation();
  return (
    <>
      <p className="beta-splash__footer">{t('betaSplash.footer')}</p>
      <p className="beta-splash__social">
        {t('betaSplash.follow')}{' '}
        <a href={splashYouTubeUrl} target="_blank" rel="noreferrer noopener">
          YouTube
        </a>
        {' · '}
        <a href={splashXUrl} target="_blank" rel="noreferrer noopener">
          X
        </a>
        {' · '}
        <a href={splashTikTokUrl} target="_blank" rel="noreferrer noopener">
          TikTok
        </a>
      </p>
      <nav className="beta-splash__legal" aria-label={t('footer.links')}>
        <a href={PROJECTS_URL} target="_blank" rel="noreferrer noopener">
          {t('footer.projects')}
        </a>
        <a href="/terms">{t('legal.terms')}</a>
        <a href="/privacy">{t('legal.privacy')}</a>
      </nav>
    </>
  );
}
