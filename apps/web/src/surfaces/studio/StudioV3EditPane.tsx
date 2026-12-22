import { useEffect, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { CodeActionsMode } from './CodeActionsMenu.js';
import { CodeSurface } from './CodeSurface.js';
import { EditorPanel } from './EditorPanel.js';
import type { StudioEditSubTab, StudioV3EditHandle } from './studioV3EditHandle.js';

export function StudioV3EditPane({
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
  editHandleRef: MutableRefObject<StudioV3EditHandle | null>;
  onCanPublishChange: (can: boolean) => void;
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
    <div className="studio-v3-edit-layout" data-testid="studio-v3-edit-pane">
      <div className="studio-v3-stage-pane">
        <div className="studio-v3-stage-frame">{stageNode}</div>
      </div>

      <section className="studio-v3-edit-right" aria-label={t('studioV3.modeEdit')}>
        <div className="studio-v3-subtabs">
          <div className="studio-v3-subtab-group" role="tablist" aria-label={t('studioV3.editSubTabsAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'params'}
              className={`studio-v3-subtab-btn${subTab === 'params' ? ' is-active' : ''}`}
              data-testid="studio-v3-subtab-params"
              onClick={() => onSelectSubTab('params')}
            >
              {t('studioV3.subTabParams')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'board'}
              className={`studio-v3-subtab-btn${subTab === 'board' ? ' is-active' : ''}`}
              data-testid="studio-v3-subtab-board"
              onClick={() => onSelectSubTab('board')}
            >
              {t('studioV3.subTabBoard')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'code'}
              disabled={!canCode}
              className={`studio-v3-subtab-btn${subTab === 'code' ? ' is-active' : ''}`}
              data-testid="studio-v3-subtab-code"
              onClick={() => onSelectSubTab('code')}
            >
              {t('studioV3.subTabCode')}
            </button>
          </div>
          <span className="studio-v3-draft-badge" data-testid="studio-v3-draft-unpublished-pill">
            {t('studioV3.draftUnpublished')}
          </span>
        </div>

        {!isCode && isPlatformAgentActive ? (
          <div className="code-surface-self-warning" role="status" data-testid="editor-agent-publish-paused">
            {t('studioV3.paramsAgentPublishPaused')}
          </div>
        ) : null}

        <div className="studio-v3-edit-body" data-edit-subtab={subTab}>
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
              embeddedInStudioV3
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
              embeddedInStudioV3
              editHandleRef={editHandleRef}
              onCanPublishChange={onCanPublishChange}
            />
          ) : (
            <div className="studio-v3-no-params" data-testid="studio-v3-no-params">
              <h3>{t('studioV3.noParamsTitle')}</h3>
              <p>{t('studioV3.noParamsDesc')}</p>
              <div className="studio-actions">
                {canCode ? (
                  <button type="button" className="primary-btn" onClick={() => onSelectSubTab('code')}>
                    {t('studioV3.openCodeAction')}
                  </button>
                ) : null}
                <button type="button" className="secondary-btn" onClick={onAskAssistantForSliders}>
                  {t('studioV3.askAssistantForSliders')}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
