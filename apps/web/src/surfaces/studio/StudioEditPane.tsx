import { useEffect, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { CodeActionsMode } from './CodeActionsMenu.js';
import { CodeSurface } from './CodeSurface.js';
import { EditorPanel } from './EditorPanel.js';
import type { StudioEditSubTab, StudioEditHandle, StudioPublishStateUpdate } from './studioEditHandle.js';

export function StudioEditPane({
  game,
  isCode,
  subTab,
  hasBoard,
  onHasBoardChange,
  onSelectSubTab,
  editorPushRef,
  editorController,
  onOpenPlaytest,
  onBackToBuild,
  onOpenCode,
  onAskAssistantForSliders,
  pendingCodeActions,
  onPendingCodeActionsConsumed,
  onPreviewReady,
  onActionsMenuCancelled,
  editHandleRef,
  onCanPublishChange,
  onDisabledReasonChange,
  onEditorPublishStateChange,
  isPlatformAgentActive,
  hasPendingChanges,
  panelAction,
}: {
  game: StudioShelfGame;
  isCode: boolean;
  subTab: StudioEditSubTab;
  hasBoard: boolean;
  onHasBoardChange: (hasBoard: boolean) => void;
  onSelectSubTab: (next: StudioEditSubTab) => void;
  editorPushRef: MutableRefObject<EditorContentPush | null>;
  editorController: EditorControllerState | null;
  onOpenPlaytest: () => void;
  onBackToBuild: () => void;
  onOpenCode?: () => void;
  onAskAssistantForSliders: () => void;
  pendingCodeActions: { mode: CodeActionsMode; nonce: number } | null;
  onPendingCodeActionsConsumed: () => void;
  onPreviewReady: (html: string) => void;
  onActionsMenuCancelled: () => void;
  editHandleRef: MutableRefObject<StudioEditHandle | null>;
  onCanPublishChange: (can: boolean) => void;
  onDisabledReasonChange?: (reason: string | null) => void;
  onEditorPublishStateChange?: (update: StudioPublishStateUpdate) => void;
  isPlatformAgentActive: boolean;
  hasPendingChanges: boolean;
  panelAction?: ReactNode;
}) {
  const { t } = useTranslation();
  const hasParams = Boolean(game.editable);
  const headActions = (
    <>
      {hasPendingChanges ? (
        <span className="studio-draft-badge" data-testid="studio-draft-unpublished-pill">
          {t('studioShell.draftUnpublished')}
        </span>
      ) : null}
      {panelAction}
    </>
  );

  useEffect(() => {
    if (!isCode && !hasParams) {
      onCanPublishChange(false);
      onHasBoardChange(false);
    }
  }, [isCode, hasParams, onCanPublishChange, onHasBoardChange]);

  return (
    <section
      className="studio-edit-right"
      data-testid="studio-edit-pane"
      aria-label={t(isCode ? 'studioShell.modeCode' : 'studioShell.modeEdit')}
    >
      {isCode ? null : (
        <div className="studio-subtabs">
          {hasBoard ? (
            <div className="studio-subtab-group" role="tablist" aria-label={t('studioShell.editSubTabsAria')}>
              {(['params', 'board'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={subTab === id}
                  className={`studio-subtab-btn${subTab === id ? ' is-active' : ''}`}
                  data-testid={`studio-subtab-${id}`}
                  onClick={() => onSelectSubTab(id)}
                >
                  {t(id === 'params' ? 'studioShell.subTabParams' : 'studioShell.subTabBoard')}
                </button>
              ))}
            </div>
          ) : (
            <h3 className="studio-side-title" data-testid="studio-edit-title">
              {t('studioShell.subTabParams')}
            </h3>
          )}
          {headActions}
        </div>
      )}

      {!isCode && isPlatformAgentActive ? (
        <div className="code-surface-self-warning" role="status" data-testid="editor-agent-publish-paused">
          {t('studioShell.paramsAgentPublishPaused')}
        </div>
      ) : null}

      <div className="studio-edit-body" data-edit-subtab={isCode ? undefined : subTab}>
        {isCode && game.slug ? (
          <CodeSurface
            key={game.token}
            slug={game.slug}
            onBack={onBackToBuild}
            headerActions={headActions}
            editorPushRef={editorPushRef}
            pendingActionsMode={pendingCodeActions}
            onPendingActionsModeConsumed={onPendingCodeActionsConsumed}
            onPreviewReady={onPreviewReady}
            onActionsMenuCancelled={onActionsMenuCancelled}
            editHandleRef={editHandleRef}
            onCanPublishChange={onCanPublishChange}
            onDisabledReasonChange={onDisabledReasonChange}
          />
        ) : hasParams ? (
          <EditorPanel
            key={game.token}
            game={game}
            editorPushRef={editorPushRef}
            controller={editorController}
            onOpenPlaytest={onOpenPlaytest}
            onBack={onBackToBuild}
            editHandleRef={editHandleRef}
            onCanPublishChange={onCanPublishChange}
            onDisabledReasonChange={onDisabledReasonChange}
            onHasBoardChange={onHasBoardChange}
            onPublishStateChange={onEditorPublishStateChange}
          />
        ) : (
          <div className="studio-no-params" data-testid="studio-no-params">
            <h3>{t('studioShell.noParamsTitle')}</h3>
            <p>{t('studioShell.noParamsDesc')}</p>
            <div className="studio-actions">
              {onOpenCode ? (
                <button type="button" className="primary-btn" onClick={onOpenCode}>
                  {t('studioShell.openCodeAction')}
                </button>
              ) : null}
              <button type="button" className="secondary-btn" onClick={onAskAssistantForSliders}>
                {t('studioShell.askAssistantForSliders')}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
