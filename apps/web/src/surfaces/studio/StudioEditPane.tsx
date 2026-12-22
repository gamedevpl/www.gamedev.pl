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
  subTab,
  onSelectSubTab,
  stageNode,
  editorPushRef,
  editorController,
  onOpenPlaytest,
  onBackToBuild,
  onAskAssistantForSliders,
  pendingCodeActions,
  onPendingCodeActionsConsumed,
  onPreviewReady,
  onActionsMenuCancelled,
  editHandleRef,
  onCanPublishChange,
  onEditorPublishStateChange,
  isPlatformAgentActive,
}: {
  game: StudioShelfGame;
  subTab: StudioEditSubTab;
  onSelectSubTab: (next: StudioEditSubTab) => void;
  stageNode: ReactNode;
  editorPushRef: MutableRefObject<EditorContentPush | null>;
  editorController: EditorControllerState | null;
  onOpenPlaytest: () => void;
  onBackToBuild: () => void;
  onAskAssistantForSliders: () => void;
  pendingCodeActions: { mode: CodeActionsMode; nonce: number } | null;
  onPendingCodeActionsConsumed: () => void;
  onPreviewReady: (html: string) => void;
  onActionsMenuCancelled: () => void;
  editHandleRef: MutableRefObject<StudioEditHandle | null>;
  onCanPublishChange: (can: boolean) => void;
  onEditorPublishStateChange?: (update: StudioPublishStateUpdate) => void;
  isPlatformAgentActive: boolean;
}) {
  const { t } = useTranslation();
  const isCode = subTab === 'code';
  const hasParams = Boolean(game.editable);
  const canCode = Boolean(game.codeSurface && game.slug);

  useEffect(() => {
    if (!isCode && !hasParams) onCanPublishChange(false);
  }, [isCode, hasParams, onCanPublishChange]);

  return (
    <div className="studio-edit-layout" data-testid="studio-edit-pane">
      <div className="studio-stage-pane">
        <div className="studio-stage-box">{stageNode}</div>
      </div>

      <section className="studio-edit-right" aria-label={t('studioShell.modeEdit')}>
        <div className="studio-subtabs">
          <div className="studio-subtab-group" role="tablist" aria-label={t('studioShell.editSubTabsAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'params'}
              className={`studio-subtab-btn${subTab === 'params' ? ' is-active' : ''}`}
              data-testid="studio-subtab-params"
              onClick={() => onSelectSubTab('params')}
            >
              {t('studioShell.subTabParams')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'board'}
              className={`studio-subtab-btn${subTab === 'board' ? ' is-active' : ''}`}
              data-testid="studio-subtab-board"
              onClick={() => onSelectSubTab('board')}
            >
              {t('studioShell.subTabBoard')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'code'}
              disabled={!canCode}
              className={`studio-subtab-btn${subTab === 'code' ? ' is-active' : ''}`}
              data-testid="studio-subtab-code"
              onClick={() => onSelectSubTab('code')}
            >
              {t('studioShell.subTabCode')}
            </button>
          </div>
          <span className="studio-draft-badge" data-testid="studio-draft-unpublished-pill">
            {t('studioShell.draftUnpublished')}
          </span>
        </div>

        {!isCode && isPlatformAgentActive ? (
          <div className="code-surface-self-warning" role="status" data-testid="editor-agent-publish-paused">
            {t('studioShell.paramsAgentPublishPaused')}
          </div>
        ) : null}

        <div className="studio-edit-body" data-edit-subtab={subTab}>
          {isCode && game.slug ? (
            <CodeSurface
              key={game.token}
              slug={game.slug}
              onBack={onBackToBuild}
              editorPushRef={editorPushRef}
              pendingActionsMode={pendingCodeActions}
              onPendingActionsModeConsumed={onPendingCodeActionsConsumed}
              onPreviewReady={onPreviewReady}
              onActionsMenuCancelled={onActionsMenuCancelled}
              editHandleRef={editHandleRef}
              onCanPublishChange={onCanPublishChange}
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
              onPublishStateChange={onEditorPublishStateChange}
            />
          ) : (
            <div className="studio-no-params" data-testid="studio-no-params">
              <h3>{t('studioShell.noParamsTitle')}</h3>
              <p>{t('studioShell.noParamsDesc')}</p>
              <div className="studio-actions">
                {canCode ? (
                  <button type="button" className="primary-btn" onClick={() => onSelectSubTab('code')}>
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
    </div>
  );
}
