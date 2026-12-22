import { useTranslation } from 'react-i18next';

export function CodeSurfaceStatusFooter({
  liveBudget,
  saveState,
  hasWorkingCopy,
  workingCopyLabel,
  syncPreviewState,
  onBack,
  livePush,
  roundOpenedNotice,
  rebuildError,
  discardState,
  deliverState,
  onRequestDiscard,
  embeddedInStudioV3,
  onDeliver,
  deliverMessage,
  missingRequiredPath,
  restoringPath,
  onRestoreMissing,
}: {
  liveBudget: { lines: number; maxLines: number; oversize: boolean } | null;
  saveState: string;
  hasWorkingCopy: boolean;
  workingCopyLabel: string;
  syncPreviewState: string;
  onBack: () => void;
  livePush: boolean;
  roundOpenedNotice: boolean;
  rebuildError: boolean;
  discardState: string;
  deliverState: string;
  onRequestDiscard: () => void;
  embeddedInStudioV3: boolean;
  onDeliver: () => void;
  deliverMessage: string | null;
  missingRequiredPath: string | null;
  restoringPath: string | null;
  onRestoreMissing: (path: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <footer className="code-surface-statusbar">
      <div className="code-surface-statusbar-row">
        <div className="code-surface-statusbar-left">
          {liveBudget ? (
            <span
              className={`code-surface-statusbar-item code-surface-budget${liveBudget.oversize ? ' is-oversize' : ''}`}
            >
              {t('studioPanel.code.budget', { lines: liveBudget.lines, maxLines: liveBudget.maxLines })}
            </span>
          ) : null}
          <span
            className={`code-surface-statusbar-item code-surface-save-state is-${saveState}${hasWorkingCopy ? ' has-changes' : ''}`}
            aria-live="polite"
            data-testid="code-working-copy-status"
          >
            {workingCopyLabel}
          </span>
          {syncPreviewState === 'pending' ? (
            <span className="code-surface-statusbar-item code-surface-preview-status is-pending" aria-live="polite">
              <span className="status-preview-spinner" aria-hidden="true" /> {t('studioPanel.code.previewSyncing')}
            </span>
          ) : null}
          {syncPreviewState === 'ready' ? (
            <button
              type="button"
              className="code-surface-statusbar-item code-surface-preview-status is-ready"
              onClick={onBack}
            >
              {t('studioPanel.code.previewSyncReady')}
            </button>
          ) : null}
          {livePush ? (
            <span className="code-surface-statusbar-item code-surface-live-push" aria-live="polite">
              {t('studioPanel.code.livePush')}
            </span>
          ) : null}
          {roundOpenedNotice ? (
            <span className="code-surface-statusbar-item code-surface-round-opened" aria-live="polite">
              {t('studioPanel.code.roundOpened')}
            </span>
          ) : null}
          {rebuildError ? (
            <span className="code-surface-statusbar-item code-surface-rebuild-error">
              {t('studioPanel.code.rebuildError')}
            </span>
          ) : null}
        </div>

        <div className="code-surface-deliver">
          {hasWorkingCopy ? (
            <button
              type="button"
              className="code-surface-statusbar-item code-surface-discard"
              disabled={discardState === 'discarding' || deliverState === 'delivering'}
              onClick={onRequestDiscard}
            >
              {discardState === 'discarding' ? t('studioPanel.code.discarding') : t('studioPanel.code.discard')}
            </button>
          ) : null}
          <span
            className="code-surface-statusbar-item code-surface-publish-hint"
            aria-label={t('studioPanel.code.publishHintTitle')}
            tabIndex={0}
            title={t('studioPanel.code.publishHintTitle')}
          >
            {t('studioPanel.code.publishHint')}
          </span>
          {embeddedInStudioV3 ? null : (
            <button
              type="button"
              className="code-surface-statusbar-item code-surface-deliver-btn"
              disabled={!hasWorkingCopy || deliverState === 'delivering' || discardState === 'discarding'}
              onClick={onDeliver}
            >
              {deliverState === 'delivering' ? t('studioPanel.code.delivering') : t('studioPanel.code.deliver')}
            </button>
          )}
        </div>
      </div>

      {deliverMessage ? (
        <span
          className={`code-surface-deliver-message${deliverState === 'delivered' ? '' : ' is-error'}`}
          role="status"
        >
          {deliverMessage}
          {missingRequiredPath ? (
            <button
              type="button"
              className="code-surface-deliver-fix"
              disabled={restoringPath !== null}
              onClick={() => onRestoreMissing(missingRequiredPath)}
            >
              {restoringPath === missingRequiredPath
                ? t('studioPanel.code.restoring')
                : t('studioPanel.code.restoreFile', { path: missingRequiredPath })}
            </button>
          ) : null}
        </span>
      ) : null}
    </footer>
  );
}
