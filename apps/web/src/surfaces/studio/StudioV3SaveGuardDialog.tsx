import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';

export type SaveGuardState = null | {
  kind: 'error' | 'conflict';
  busy?: boolean;
};

export function StudioV3SaveGuardDialog({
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
        className="claim-handle-modal-card studio-submit-confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={`studio-save-guard-${state.kind}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="claim-handle-modal-head">
          <h2 id={titleId}>{isConflict ? t('studioV3.conflictTitle') : t('studioV3.saveErrorTitle')}</h2>
        </header>
        <p className="studio-submit-confirm-copy">
          {isConflict ? t('studioV3.conflictDesc') : t('studioV3.saveErrorDesc')}
        </p>
        <div className="studio-submit-confirm-actions">
          {isConflict ? (
            <>
              <button type="button" className="secondary-btn" disabled={state.busy} onClick={onLoadLatest}>
                {t('studioV3.conflictLoadLatest')}
              </button>
              <button type="button" className="primary-btn" disabled={state.busy} onClick={onKeepMine}>
                {t('studioV3.conflictKeepMine')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="secondary-btn" disabled={state.busy} onClick={onLeaveWithoutSaving}>
                {t('studioV3.saveErrorLeave')}
              </button>
              <button type="button" className="secondary-btn" disabled={state.busy} onClick={onStay}>
                {t('studioV3.saveErrorStay')}
              </button>
              <button type="button" className="primary-btn" disabled={state.busy} onClick={onRetry}>
                {t('studioV3.saveErrorRetry')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
