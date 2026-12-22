import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { PixelIcon } from '../../PixelIcon.js';
import { sealPreview } from '../../submissionApi.js';
import { recordStudioModeOpened, recordStudioPublishCtaClicked } from '../../visitTelemetry.js';
import type { StudioTab } from '../../core/router.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { pokeStudioStatus } from './studioStatusStore.js';
import { StudioV3BuildBanner } from './StudioV3BuildBanner.js';
import { StudioV3EditPane } from './StudioV3EditPane.js';
import { StudioV3Header } from './StudioV3Header.js';
import { StudioV3MobileDrawer } from './StudioV3MobileDrawer.js';
import type { SaveGuardState } from './StudioV3SaveGuardDialog.js';
import { StudioV3ShellDialogs } from './StudioV3ShellDialogs.js';
import type { StudioV3ShellProps } from './studioV3ShellTypes.js';
import type { StudioEditSubTab, StudioV3EditHandle } from './studioV3EditHandle.js';
import './studio-v3-shell.css';
import './studio-v3-mobile.css';

function modeForStudioTab(tab: StudioTab): StudioMode {
  if (tab === 'details') return 'manage';
  if (tab === 'edit' || tab === 'code') return 'edit';
  return 'build';
}

export function StudioV3Shell({
  game,
  shelfGames,
  studioStatus,
  userHandle,
  tab,
  openTab,
  onSelectGame,
  onNavigate,
  onPlay,
  isCompact,
  stageHasHtml,
  stageRawHtml,
  stageOrientation,
  stageNode,
  threadNode,
  renderShelfSidebar,
  inviteInboxesNode,
  hasPendingInboxes,
  shareSlot,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  onDaysChange,
  onOpenPlaytest,
  onSelectPreviewVersion,
  activePreviewVersion,
  playingVersion,
  onReverted,
  onSwitchToPlatform,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
  onLeftGame,
  editorPushRef,
  editorController,
  pendingCodeActions,
  onPendingCodeActionsConsumed,
  onPreviewReady,
  onActionsMenuCancelled,
  onPrefillChat,
  mediaToken,
  abandonNotice,
  onDismissAbandonNotice,
  manageTab: controlledManageTab,
  onManageTabChange,
  theaterOpen: controlledTheaterOpen,
  onTheaterOpenChange,
  drawerOpen: controlledDrawerOpen,
  onDrawerOpenChange,
}: StudioV3ShellProps) {
  const { t, i18n } = useTranslation();
  const mode = modeForStudioTab(tab);
  const [editSubTab, setEditSubTab] = useState<StudioEditSubTab>(tab === 'code' ? 'code' : 'params');
  const [localManageTab, setLocalManageTab] = useState<StudioManageTab>('overview');
  const [localDrawerOpen, setLocalDrawerOpen] = useState(false);
  const [localTheaterOpen, setLocalTheaterOpen] = useState(false);
  const manageTab = controlledManageTab ?? localManageTab;
  const setManageTab = onManageTabChange ?? setLocalManageTab;
  const drawerOpen = controlledDrawerOpen ?? localDrawerOpen;
  const setDrawerOpen = onDrawerOpenChange ?? setLocalDrawerOpen;
  const theaterOpen = controlledTheaterOpen ?? localTheaterOpen;
  const setTheaterOpen = onTheaterOpenChange ?? setLocalTheaterOpen;
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [editCanPublish, setEditCanPublish] = useState(false);
  const [saveGuard, setSaveGuard] = useState<SaveGuardState>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const editHandleRef = useRef<StudioV3EditHandle | null>(null);

  useEffect(() => {
    if (tab === 'code') setEditSubTab('code');
    else if (tab === 'edit' && editSubTab === 'code') setEditSubTab('params');
  }, [tab, editSubTab]);

  useEffect(() => {
    if (mode !== 'edit') setEditCanPublish(false);
  }, [mode]);

  useEffect(() => {
    recordStudioModeOpened(mode);
  }, [mode]);

  const activeEditSubTab: StudioEditSubTab = tab === 'code' ? 'code' : editSubTab === 'code' ? 'params' : editSubTab;

  const isOwner = game.viewerRole !== 'editor';
  const showProjectRail = shelfGames.length >= 2;
  const snapshot = useMemo(
    () =>
      deriveStudioPublishSnapshot({
        game,
        status: studioStatus,
        userHandle,
        mode,
        editSubTab: activeEditSubTab,
        stageHasHtml,
      }),
    [game, studioStatus, userHandle, mode, activeEditSubTab, stageHasHtml],
  );

  const guardAndRun = useCallback(
    async (action: () => void) => {
      if (mode !== 'edit' || !editHandleRef.current) {
        action();
        return;
      }
      const outcome = await editHandleRef.current.flushBeforeLeave();
      if (outcome === 'ok') {
        action();
        return;
      }
      pendingActionRef.current = action;
      setSaveGuard({ kind: outcome });
    },
    [mode],
  );

  const handleModeChange = (next: StudioMode) => {
    if (next === mode) return;
    void guardAndRun(() => {
      if (next === 'build') openTab('thread');
      else if (next === 'manage') openTab('details');
      else openTab(editSubTab === 'code' ? 'code' : 'edit');
    });
  };

  const handleSelectEditSubTab = (next: StudioEditSubTab) => {
    if (next === editSubTab) return;
    void guardAndRun(() => {
      setEditSubTab(next);
      openTab(next === 'code' ? 'code' : 'edit');
    });
  };

  const guardedNavigate = useCallback(
    (path: string) => {
      void guardAndRun(() => onNavigate(path));
    },
    [guardAndRun, onNavigate],
  );

  const submitEnabled = (() => {
    if (!isOwner) return false;
    if (mode === 'edit') return editCanPublish && Boolean(editHandleRef.current);
    return snapshot.canSubmitPreview;
  })();

  const handleConfirmSubmit = async () => {
    setSubmitBusy(true);
    setSubmitError(null);
    recordStudioPublishCtaClicked('bar');
    try {
      if (mode === 'edit') {
        if (!editHandleRef.current) return;
        const result = await editHandleRef.current.publish();
        if (!result.ok) {
          setSubmitError(result.error);
          return;
        }
      } else {
        await sealPreview(mediaToken);
      }
      pokeStudioStatus(mediaToken, i18n.language);
      setSubmitConfirmOpen(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitBusy(false);
    }
  };

  const publicPlaySlug = snapshot.catalogLive && game.slug ? game.slug : undefined;

  const guardedSelectGame = useCallback(
    (token: string) => {
      if (token === game.token) {
        setDrawerOpen(false);
        return;
      }
      void guardAndRun(() => {
        setDrawerOpen(false);
        onSelectGame(token);
      });
    },
    [game.token, guardAndRun, onSelectGame, setDrawerOpen],
  );
  const shelfSidebarNode = renderShelfSidebar(guardedSelectGame, () => {
    setDrawerOpen(false);
    guardedNavigate('/');
  });

  const isPlatformAgentActive = Boolean(
    studioStatus &&
    studioStatus.builder !== 'self' &&
    (studioStatus.status === 'building' || studioStatus.status === 'queued'),
  );
  const panelTitle = studioStatus?.builder === 'self' ? t('studioV3.selfAgentTitle') : t('studioV3.assistantTitle');

  return (
    <div className="studio-v3-shell" data-testid="studio-v3-shell">
      <StudioV3Header
        title={game.title}
        hasSlug={Boolean(game.slug)}
        isOwner={isOwner}
        mode={mode}
        onModeChange={handleModeChange}
        snapshot={snapshot}
        submitEnabled={submitEnabled}
        submitBusy={submitBusy}
        onClickSubmit={() => {
          setSubmitError(null);
          setSubmitConfirmOpen(true);
        }}
        onClickPlayPublic={() => setTheaterOpen(true)}
        shareSlot={shareSlot}
        onHome={() => guardedNavigate('/')}
        onStudio={() => guardedNavigate('/studio')}
        onOpenMobileDrawer={() => setDrawerOpen(true)}
        drawerHasBadge={hasPendingInboxes}
        isCompact={isCompact}
        onNavigate={guardedNavigate}
      />

      {abandonNotice ? (
        <aside className="studio-abandon-notice" role="status" aria-live="polite">
          <PixelIcon name="trash" size={16} className="studio-abandon-notice__icon" />
          <p className="studio-abandon-notice__text">
            {t('studioPanel.overview.abandonNotice', { title: abandonNotice })}
          </p>
          <button
            type="button"
            className="studio-abandon-notice__close"
            onClick={onDismissAbandonNotice}
            aria-label={t('studioPanel.overview.abandonNoticeDismiss')}
            title={t('studioPanel.overview.abandonNoticeDismiss')}
          >
            <PixelIcon name="close" size={12} />
          </button>
        </aside>
      ) : null}

      {!isCompact && !showProjectRail && hasPendingInboxes ? (
        <div className="studio-v3-pinned-inboxes" data-testid="studio-v3-pinned-inboxes">
          {inviteInboxesNode}
        </div>
      ) : null}

      {(!isCompact && !showProjectRail && !hasPendingInboxes) || (isCompact && !drawerOpen) ? (
        <div hidden>{inviteInboxesNode}</div>
      ) : null}

      <div className="studio-v3-workspace">
        {!isCompact && showProjectRail ? (
          <aside className="studio-v3-project-rail" data-testid="studio-v3-project-rail">
            {inviteInboxesNode}
            {shelfSidebarNode}
          </aside>
        ) : null}

        <div className="studio-v3-main">
          {mode === 'build' ? (
            <div className="studio-v3-build-layout" data-testid="studio-v3-build-pane">
              <div className="studio-v3-stage-pane">
                <div className="studio-v3-stage-frame">{stageNode}</div>
              </div>
              <aside className="studio-v3-side-panel" aria-label={panelTitle}>
                <header className="studio-v3-side-head">
                  <h3 className="studio-v3-side-title" data-testid="studio-v3-side-title">
                    {panelTitle}
                  </h3>
                </header>
                <StudioV3BuildBanner
                  game={game}
                  status={studioStatus}
                  token={mediaToken}
                  snapshot={snapshot}
                  onSwitchToPlatform={onSwitchToPlatform}
                  onSendErrorsToOwnAgent={() => onPrefillChat(t('studioV3.sendErrorsPrompt'))}
                  onFixWithAssistant={() => onPrefillChat(t('studioV3.fixGatePrompt'))}
                  onOpenManageRemoval={() => {
                    setManageTab('overview');
                    openTab('details');
                  }}
                  onAbandoned={onRemoved}
                  onRetried={() => pokeStudioStatus(mediaToken, i18n.language)}
                />
                <div className="studio-v3-side-body">{threadNode}</div>
              </aside>
            </div>
          ) : mode === 'edit' ? (
            <StudioV3EditPane
              game={game}
              subTab={activeEditSubTab}
              onSelectSubTab={handleSelectEditSubTab}
              stageNode={stageNode}
              editorPushRef={editorPushRef}
              editorController={editorController}
              onOpenPlaytest={onOpenPlaytest}
              onBackToBuild={() => handleModeChange('build')}
              onAskAssistantForSliders={() => {
                onPrefillChat(t('studioV3.askSlidersPrompt'));
                openTab('thread');
              }}
              pendingCodeActions={pendingCodeActions}
              onPendingCodeActionsConsumed={onPendingCodeActionsConsumed}
              onPreviewReady={onPreviewReady}
              onActionsMenuCancelled={onActionsMenuCancelled}
              editHandleRef={editHandleRef}
              onCanPublishChange={setEditCanPublish}
              isPlatformAgentActive={isPlatformAgentActive}
            />
          ) : (
            <StudioManagePanel
              game={game}
              mediaToken={mediaToken}
              health={health}
              days={days}
              healthDays={healthDays}
              truncated={truncated}
              scorecard={scorecard}
              activeTab={manageTab}
              onTabChange={setManageTab}
              onDaysChange={onDaysChange}
              onOpenPlaytest={() => {
                openTab('thread');
                onOpenPlaytest();
              }}
              onSelectPreviewVersion={onSelectPreviewVersion}
              activePreviewVersion={activePreviewVersion}
              playingVersion={playingVersion}
              onReverted={onReverted}
              onSwitchToPlatform={onSwitchToPlatform}
              onPlay={() => game.slug && onPlay(game.slug)}
              onNavigate={guardedNavigate}
              onDraftSharedChange={onDraftSharedChange}
              onUnpublished={onUnpublished}
              onRemoved={onRemoved}
              onLeftGame={onLeftGame}
              standalone
            />
          )}
        </div>
      </div>

      <nav className="studio-v3-mobile-tabs" role="tablist" aria-label={t('studioV3.modesAria')}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'build'}
          className={`studio-v3-mobile-tab${mode === 'build' ? ' is-active' : ''}`}
          onClick={() => handleModeChange('build')}
        >
          {t('studioV3.modeBuild')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'edit'}
          disabled={!game.slug}
          className={`studio-v3-mobile-tab${mode === 'edit' ? ' is-active' : ''}`}
          onClick={() => handleModeChange('edit')}
        >
          {t('studioV3.modeEdit')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'manage'}
          className={`studio-v3-mobile-tab${mode === 'manage' ? ' is-active' : ''}`}
          onClick={() => handleModeChange('manage')}
        >
          {t('studioV3.modeManage')}
        </button>
      </nav>

      <StudioV3MobileDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onNavigateHome={() => guardedNavigate('/')}
        shelfContent={shelfSidebarNode}
        inviteInboxes={isCompact && drawerOpen ? inviteInboxesNode : null}
      />

      <StudioV3ShellDialogs
        title={game.title}
        snapshot={snapshot}
        submitConfirmOpen={submitConfirmOpen}
        submitBusy={submitBusy}
        submitError={submitError}
        onConfirmSubmit={() => void handleConfirmSubmit()}
        onCloseSubmit={() => setSubmitConfirmOpen(false)}
        saveGuard={saveGuard}
        onStay={() => {
          pendingActionRef.current = null;
          setSaveGuard(null);
        }}
        onLeaveWithoutSaving={() => {
          const action = pendingActionRef.current;
          pendingActionRef.current = null;
          setSaveGuard(null);
          action?.();
        }}
        onRetry={() => {
          const action = pendingActionRef.current;
          if (!action) return;
          setSaveGuard({ kind: 'error', busy: true });
          void guardAndRun(() => {
            pendingActionRef.current = null;
            setSaveGuard(null);
            action();
          });
        }}
        onLoadLatest={() => {
          const action = pendingActionRef.current;
          setSaveGuard({ kind: 'conflict', busy: true });
          void editHandleRef.current?.reloadLatest?.().finally(() => {
            pendingActionRef.current = null;
            setSaveGuard(null);
            action?.();
          });
        }}
        onKeepMine={() => {
          const action = pendingActionRef.current;
          setSaveGuard({ kind: 'conflict', busy: true });
          void editHandleRef.current?.forceKeepMine?.().then((ok) => {
            if (!ok) {
              setSaveGuard({ kind: 'error' });
              return;
            }
            pendingActionRef.current = null;
            setSaveGuard(null);
            action?.();
          });
        }}
        theaterOpen={theaterOpen}
        publicPlaySlug={publicPlaySlug}
        stageRawHtml={stageRawHtml}
        stageOrientation={stageOrientation}
        onCloseTheater={() => setTheaterOpen(false)}
      />
    </div>
  );
}
