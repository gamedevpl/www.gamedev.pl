import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';

export function EditorPanelHeadActions({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onTryDraft,
  embeddedInStudioV3,
  isEditorRole,
  publishing,
  publishDisabled,
  onPublish,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTryDraft: () => void;
  embeddedInStudioV3?: boolean;
  isEditorRole: boolean;
  publishing: boolean;
  publishDisabled: boolean;
  onPublish: () => void;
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
      {embeddedInStudioV3 ? null : isEditorRole ? (
        <span className="studio-v3-owner-publishes">{t('studioV3.ownerPublishes')}</span>
      ) : (
        <button type="button" className="studio-head-action is-primary" disabled={publishDisabled} onClick={onPublish}>
          {publishing ? t('studioPanel.editor.publishing') : t('studioPanel.editor.publish')}
        </button>
      )}
    </div>
  );
}
