import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';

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
      <button type="button" className="studio-head-action" disabled={!canUndo} onClick={onUndo}>
        ↶
      </button>
      <button type="button" className="studio-head-action" disabled={!canRedo} onClick={onRedo}>
        ↷
      </button>
      <button type="button" className="studio-head-action" onClick={onTryDraft}>
        <PixelIcon name="play" size={12} /> {t('studioPanel.editor.tryDraft')}
      </button>
    </div>
  );
}
