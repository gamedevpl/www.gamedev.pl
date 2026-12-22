import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';
import type { StudioSubmitTarget } from './studioPublishState.js';
import './studio-submit-confirm.css';

const MAX_SHOWN_CHANGES = 8;

export function StudioSubmitConfirmDialog({
  isOpen,
  gameTitle,
  target,
  tag,
  changes,
  busy,
  waiting,
  error,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  gameTitle: string;
  target: StudioSubmitTarget;
  tag?: string | null;
  changes?: string[];
  busy: boolean;
  waiting?: string | null;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(isOpen, cardRef, () => {
    if (!busy) onClose();
  });

  if (!isOpen) return null;

  const targetSummary =
    target === 'code'
      ? tag
        ? t('studioShell.submitTargetCodeTag', { tag })
        : t('studioShell.submitTargetCode')
      : target === 'editor'
        ? tag
          ? t('studioShell.submitTargetEditorTag', { tag })
          : t('studioShell.submitTargetEditor')
        : tag
          ? t('studioShell.submitTargetPreviewTag', { tag })
          : t('studioShell.submitTargetPreview');
  const changeList = changes ?? [];
  const visibleChanges = changeList.slice(0, MAX_SHOWN_CHANGES);
  const extraChanges = changeList.length - visibleChanges.length;
  const confirmDisabled = busy || Boolean(waiting);

  return createPortal(
    <div
      className="modal-backdrop claim-handle-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="claim-handle-modal-card studio-submit-confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="claim-handle-modal-head">
          <h2 id={titleId}>{t('studioShell.submitConfirmTitle')}</h2>
        </header>
        <div className="studio-submit-confirm-meta" data-testid="studio-submit-game-meta">
          <strong>{gameTitle}</strong>
          {tag ? <span className="studio-submit-confirm-tag">{tag}</span> : null}
        </div>
        <p className="studio-submit-confirm-what" data-testid="studio-submit-target">
          {targetSummary}
        </p>
        {visibleChanges.length > 0 ? (
          <div className="studio-submit-confirm-changes" data-testid="studio-submit-changes">
            <span className="studio-submit-confirm-changes-head">{t('studioShell.submitChangesHeading')}</span>
            <ul>
              {visibleChanges.map((item) => (
                <li key={item}>{item}</li>
              ))}
              {extraChanges > 0 ? (
                <li className="is-more">{t('studioShell.submitChangesMore', { count: extraChanges })}</li>
              ) : null}
            </ul>
          </div>
        ) : null}
        <p className="studio-submit-confirm-copy">{t('studioShell.submitRightsAndOperator')}</p>
        {waiting ? (
          <p className="studio-banner-note" role="status" data-testid="studio-submit-waiting">
            {waiting}
          </p>
        ) : null}
        {error ? (
          <p className="studio-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="studio-submit-confirm-actions">
          <button type="button" className="secondary-btn" disabled={busy} onClick={onClose}>
            {t('studioPanel.overview.cancel')}
          </button>
          <button type="button" className="primary-btn" disabled={confirmDisabled} onClick={onConfirm}>
            {busy || waiting ? t('statusView.seal.sending') : t('studioShell.submitForReview')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
