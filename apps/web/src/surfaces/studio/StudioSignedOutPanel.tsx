import { useTranslation } from 'react-i18next';
import { AuthModal } from '../../AuthModal.js';
import { PixelIcon } from '../../PixelIcon.js';

export function StudioSignedOutPanel({
  authOpen,
  setAuthOpen,
}: {
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="studio-panel">
      <header className="studio-panel-header">
        <div>
          <p className="studio-kicker">{t('studioPanel.kicker')}</p>
          <h1 className="section-title">{t('studioPanel.title')}</h1>
          <p className="panel-copy">{t('studioPanel.signInHint')}</p>
        </div>
        <button type="button" className="primary-btn" onClick={() => setAuthOpen(true)}>
          <PixelIcon name="user" size={14} /> {t('header.signIn')}
        </button>
      </header>
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} />
    </section>
  );
}
