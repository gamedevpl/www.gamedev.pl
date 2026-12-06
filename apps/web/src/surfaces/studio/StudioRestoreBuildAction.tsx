import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';

export function StudioRestoreBuildAction({
  version,
  disabled,
  reverting,
  onRestore,
}: {
  version: string;
  disabled: boolean;
  reverting: boolean;
  onRestore: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        className="studio-build-action-btn is-revert"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        <PixelIcon name="undo" size={12} />
        {t(reverting ? 'studioPanel.buildHistory.reverting' : 'studioPanel.buildHistory.revertAction')}
      </button>
      <dialog
        ref={dialog}
        className="qa-confirm-dialog"
        aria-labelledby={id + '-title'}
        aria-describedby={id + '-description'}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.stopPropagation();
        }}
      >
        <h3 id={id + '-title'} className="qa-confirm-title">
          {t('studioPanel.buildHistory.restoreTitle')}
        </h3>
        <p id={id + '-description'} className="qa-confirm-desc">
          {t('studioPanel.buildHistory.restoreDescription')}
          <span className="studio-restore-version">{t('studioPanel.buildHistory.versionLabel', { version })}</span>
        </p>
        <div className="qa-confirm-actions">
          <button type="button" className="qa-confirm-btn secondary-btn" onClick={() => dialog.current?.close()}>
            {t('studioPanel.overview.cancel')}
          </button>
          <button
            type="button"
            className="qa-confirm-btn primary-btn"
            disabled={disabled}
            onClick={() => {
              dialog.current?.close();
              onRestore();
            }}
          >
            {t('studioPanel.buildHistory.restoreConfirm')}
          </button>
        </div>
      </dialog>
    </>
  );
}
