import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';
import { showStudioToast } from './studioToastStore.js';
import { useDismissed } from './useDismissed.js';

const COMMAND = 'npx gamedevpl';

export function StudioOwnEditorTip({ onOpenGuide }: { onOpenGuide: () => void }) {
  const { t } = useTranslation();
  const [dismissed, dismiss] = useDismissed('own-editor');
  if (dismissed) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(COMMAND);
      showStudioToast(t('studioUi.ownEditor.copied'));
    } catch {
      // The command is on screen to select by hand.
    }
  };
  return (
    <aside className="studio-own-editor" data-testid="studio-own-editor">
      <header>
        <h3>{t('studioUi.ownEditor.title')}</h3>
        <button type="button" className="studio-icon-btn" aria-label={t('studioUi.ownEditor.close')} onClick={dismiss}>
          <StudioIcon name="close" size={16} />
        </button>
      </header>
      <p>{t('studioUi.ownEditor.text')}</p>
      <code>{COMMAND}</code>
      <div>
        <button type="button" className="studio-cta" onClick={() => void copy()}>
          {t('studioUi.ownEditor.copy')}
        </button>
        <button type="button" className="studio-cta is-muted" onClick={onOpenGuide}>
          {t('studioShell.agentPanel.open')}
        </button>
      </div>
    </aside>
  );
}
