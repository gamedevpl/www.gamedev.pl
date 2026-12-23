import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';
import { currentStudioToast, setStudioToast, subscribeStudioToast } from './studioToastStore.js';

const VISIBLE_MS = 8_000;

export function StudioToastHost() {
  const { t } = useTranslation();
  const toast = useSyncExternalStore(subscribeStudioToast, currentStudioToast);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setStudioToast(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Leaving the studio must not strand a message.
  useEffect(() => () => setStudioToast(null), []);

  if (!toast) return null;
  return createPortal(
    <div className="studio-toast" role="status" data-testid="studio-toast">
      <span>{toast.text}</span>
      {toast.undo ? (
        <button
          type="button"
          onClick={() => {
            toast.undo?.();
            setStudioToast(null);
          }}
        >
          {t('studioUi.undo')}
        </button>
      ) : null}
      <button
        type="button"
        className="is-close"
        aria-label={t('studioPanel.close')}
        onClick={() => setStudioToast(null)}
      >
        <StudioIcon name="close" size={16} />
      </button>
    </div>,
    document.body,
  );
}
