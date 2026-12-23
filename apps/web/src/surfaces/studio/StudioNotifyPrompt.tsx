import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { platform } from '../../platform/index.js';
import { useDismissed } from './useDismissed.js';

// Offered once, while the agent works and the creator waits.
export function StudioNotifyPrompt() {
  const { t } = useTranslation();
  const [dismissed, dismiss] = useDismissed('notify');
  const [offer, setOffer] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void platform.push
      .uiState()
      .then((state) => {
        if (!cancelled) setOffer(state.show && !state.subscribed && state.permission !== 'denied');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (dismissed || !offer) return null;
  return (
    <aside className="studio-notify" data-testid="studio-notify">
      <p>{t('studioUi.notify.text')}</p>
      <button
        type="button"
        className="studio-cta is-main"
        onClick={() => {
          dismiss();
          void platform.push.subscribe().catch(() => undefined);
        }}
      >
        {t('studioUi.notify.yes')}
      </button>
      <button type="button" className="studio-cta is-muted" onClick={dismiss}>
        {t('studioUi.notify.no')}
      </button>
    </aside>
  );
}
