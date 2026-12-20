import { useTranslation } from 'react-i18next';

// Before the page request resolves, even a creator URL may open a standalone landing.
export function GamePageLoading() {
  const { t } = useTranslation();
  return (
    <div className="app-loading-screen game-page-loading" role="status" aria-label={t('gamePage.loading')}>
      <span className="app-loading-screen__spinner" aria-hidden="true" />
    </div>
  );
}
