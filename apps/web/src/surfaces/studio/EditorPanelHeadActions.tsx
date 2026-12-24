import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';

export function EditorPanelHeadActions({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onTryDraft,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTryDraft: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="editor-panel-actions">
      <button
        type="button"
        className="studio-head-action"
        aria-label={t('studioUi.undo')}
        title={t('studioUi.undo')}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <StudioIcon name="undo" size={18} />
      </button>
      <button
        type="button"
        className="studio-head-action"
        aria-label={t('studioUi.redo')}
        title={t('studioUi.redo')}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <StudioIcon name="redo" size={18} />
      </button>
      <button type="button" className="studio-head-action" onClick={onTryDraft}>
        <StudioIcon name="play" size={12} /> {t('studioPanel.editor.tryDraft')}
      </button>
    </div>
  );
}
