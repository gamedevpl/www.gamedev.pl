import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';
import './studio-guard.css';

export type SaveGuardState = null | {
  kind: 'error' | 'conflict';
  busy?: boolean;
};

export function StudioSaveGuardDialog({
  state,
  onRetry,
  onStay,
  onLeaveWithoutSaving,
  onLoadLatest,
  onKeepMine,
}: {
  state: SaveGuardState;
  onRetry: () => void;
  onStay: () => void;
  onLeaveWithoutSaving: () => void;
  onLoadLatest: () => void;
  onKeepMine: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(Boolean(state), cardRef, onStay);

  if (!state) return null;

  const isConflict = state.kind === 'conflict';

  return createPortal(
    <div className="modal-backdrop claim-handle-modal-backdrop" role="presentation" onClick={onStay}>
      <div
        ref={cardRef}
        className="studio-guard"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={`studio-save-guard-${state.kind}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id={titleId}>{isConflict ? t('studioShell.conflictTitle') : t('studioShell.saveErrorTitle')}</h2>
        </header>
        <p>{isConflict ? t('studioShell.conflictDesc') : t('studioShell.saveErrorDesc')}</p>
        <div className="studio-guard-actions">
          {isConflict ? (
            <>
              <button type="button" className="studio-cta" disabled={state.busy} onClick={onLoadLatest}>
                {t('studioShell.conflictLoadLatest')}
              </button>
              <button type="button" className="studio-cta is-main" disabled={state.busy} onClick={onKeepMine}>
                {t('studioShell.conflictKeepMine')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="studio-cta" disabled={state.busy} onClick={onLeaveWithoutSaving}>
                {t('studioShell.saveErrorLeave')}
              </button>
              <button type="button" className="studio-cta" disabled={state.busy} onClick={onStay}>
                {t('studioShell.saveErrorStay')}
              </button>
              <button type="button" className="studio-cta is-main" disabled={state.busy} onClick={onRetry}>
                {t('studioShell.saveErrorRetry')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
