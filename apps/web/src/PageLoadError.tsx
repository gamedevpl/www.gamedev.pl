import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLoadingScreen } from './AppLoadingScreen.js';
import { isRecovering, onRecoveryChange } from './chunkRecovery.js';

// Readable without a locale bundle: both can fail in one outage.
export function PageLoadError() {
  const { t, i18n } = useTranslation();
  const polish = i18n.language?.startsWith('pl');
  const recovering = useSyncExternalStore(onRecoveryChange, isRecovering);
  // The page is about to reload itself; do not ask.
  if (recovering) return <AppLoadingScreen />;
  return (
    <div className="content-load-error">
      <p>
        {t('app.surfaceLoadFailed', {
          defaultValue: polish
            ? 'Nie udało się wczytać strony. Spróbuj ją odświeżyć.'
            : 'This page could not load. Try reloading it.',
        })}
      </p>
      <button type="button" className="secondary-btn" onClick={() => window.location.reload()}>
        {t('app.reload', { defaultValue: polish ? 'Odśwież' : 'Reload' })}
      </button>
    </div>
  );
}
