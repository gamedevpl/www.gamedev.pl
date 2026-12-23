import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { recordStudioModeOpened } from '../../visitTelemetry.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';
import { createStatusActionHandler, deriveStudioNextStep } from './studioNextStep.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { pokeStudioStatus } from './studioStatusStore.js';
import { StudioBuildBanner } from './StudioBuildBanner.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';
import { StudioComposerDraftProvider } from './StudioComposerDraftContext.js';
import { StudioEditPane } from './StudioEditPane.js';
import { StudioHeader } from './StudioHeader.js';
import { StudioMobileDrawer } from './StudioMobileDrawer.js';
import { StudioAbandonNotice, StudioMobileTabs } from './StudioMobileTabs.js';
import { StudioShellDialogs } from './StudioShellDialogs.js';
import { isEditorMode, modeForStudioTab, tabForStudioMode, workspaceClassName } from './studioModes.js';
import type { StudioShellProps } from './studioShellTypes.js';
import type { StudioEditSubTab, StudioEditHandle } from './studioEditHandle.js';
import { StudioCollapsedPanel, StudioPanelCollapse, StudioProjectRail, StudioSplitter } from './StudioProjectRail.js';
import { useStudioPanelSplit } from './useStudioPanelSplit.js';
import { useStudioRail } from './useStudioRail.js';
import { useStudioSaveGuard } from './useStudioSaveGuard.js';
import { useStudioShortcuts } from './useStudioShortcuts.js';
import { useStudioSubmitConfirm } from './useStudioSubmitConfirm.js';
import './studio-banners.css';
import './studio-shell.css';
import './studio-mobile.css';

export function StudioShell({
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
  stageMaximized: controlledStageMaximized,
  onStageMaximizedChange,
  isPlayPosture = false,
}: StudioShellProps) {
  const { t, i18n } = useTranslation();
  const mode = modeForStudioTab(tab);
  const editorMode = isEditorMode(mode);
  const [editSubTab, setEditSubTab] = useState<StudioEditSubTab>('params');
  const [editHasBoard, setEditHasBoard] = useState(false);
  const [localManageTab, setLocalManageTab] = useState<StudioManageTab>('overview');
  const [localDrawerOpen, setLocalDrawerOpen] = useState(false);
  const [localTheaterOpen, setLocalTheaterOpen] = useState(false);
  const [localStageMaximized, setLocalStageMaximized] = useState(false);
  const rail = useStudioRail();
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const manageTab = controlledManageTab ?? localManageTab;
  const setManageTab = onManageTabChange ?? setLocalManageTab;
  const drawerOpen = controlledDrawerOpen ?? localDrawerOpen;
  const setDrawerOpen = onDrawerOpenChange ?? setLocalDrawerOpen;
  const theaterOpen = controlledTheaterOpen ?? localTheaterOpen;
  const setTheaterOpen = onTheaterOpenChange ?? setLocalTheaterOpen;
  const stageMaximized = (controlledStageMaximized ?? localStageMaximized) && mode !== 'manage';
  const setStageMaximized = onStageMaximizedChange ?? setLocalStageMaximized;
  const [editCanPublish, setEditCanPublish] = useState(false);
  const [editDisabledReason, setEditDisabledReason] = useState<string | null>(null);
  const editHandleRef = useRef<StudioEditHandle | null>(null);
  const workspaceGridRef = useRef<HTMLDivElement | null>(null);
  const { saveGuard, guardAndRun, onStay, onLeaveWithoutSaving, onRetry, onLoadLatest, onKeepMine } =
    useStudioSaveGuard(editorMode, editHandleRef);

  useEffect(() => {
    setEditHasBoard(false);
  }, [game.token]);

  useEffect(() => {
    if (editSubTab === 'board' && !editHasBoard) setEditSubTab('params');
  }, [editSubTab, editHasBoard]);

  useEffect(() => {
    if (editorMode) return;
    setEditCanPublish(false);
    setEditDisabledReason(null);
  }, [editorMode]);

  useEffect(() => {
    recordStudioModeOpened(mode);
  }, [mode]);

  const activeEditSubTab: StudioEditSubTab = editSubTab === 'board' && editHasBoard ? 'board' : 'params';
  const modeAccess = { hasSlug: Boolean(game.slug), canCode: Boolean(game.codeSurface && game.slug) };

  const isOwner = game.viewerRole !== 'editor';
  const showProjectRail = shelfGames.length >= 2;
  const snapshot = useMemo(
    () =>
      deriveStudioPublishSnapshot({
        game,
        status: studioStatus,
        userHandle,
        mode,
        stageHasHtml,
      }),
    [game, studioStatus, userHandle, mode, stageHasHtml],
  );

  const handleModeChange = useCallback(
    (next: StudioMode) => {
      if (isEditorMode(next) || next === mode) setStageMaximized(false);
      if (next === mode) return;
      void guardAndRun(() => openTab(tabForStudioMode(next)));
    },
    [mode, guardAndRun, openTab, setStageMaximized],
  );

  const handleSelectEditSubTab = (next: StudioEditSubTab) => {
    if (next === editSubTab) return;
    void guardAndRun(() => setEditSubTab(next));
  };

  const guardedNavigate = useCallback(
    (path: string) => {
      void guardAndRun(() => onNavigate(path));
    },
    [guardAndRun, onNavigate],
  );

  const submitEnabled = (() => {
    if (!isOwner) return false;
    if (editorMode) return editCanPublish && Boolean(editHandleRef.current);
    return snapshot.canSubmitPreview;
  })();

  const {
    submitConfirm,
    submitBusy,
    submitWaiting,
    submitError,
    openSubmitConfirm,
    closeSubmitConfirm,
    confirmSubmit,
    handleEditorPublishStateChange,
  } = useStudioSubmitConfirm({
    gameToken: game.token,
    mode,
    activeEditSubTab,
    mediaToken,
    language: i18n.language,
    submitEnabled,
    submitUnavailableMessage: t('studioShell.submitUnavailable'),
    submitTarget: snapshot.submitTarget,
    draftTag: snapshot.draftTag,
    editHandleRef,
  });

  const handleStatusAction = createStatusActionHandler({
    submit: submitEnabled ? openSubmitConfirm : null,
    askForFix: () => onPrefillChat(t('studioShell.fixGatePrompt')),
    openTab: (next, pane) => {
      setStageMaximized(false);
      void guardAndRun(() => openTab(next, pane));
    },
  });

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
  const openCreate = () => {
    setDrawerOpen(false);
    guardedNavigate('/create');
  };
  const renderShelf = (railAction?: ReactNode) => renderShelfSidebar(guardedSelectGame, openCreate, railAction);

  const isPlatformAgentActive = Boolean(
    studioStatus &&
    studioStatus.builder !== 'self' &&
    (studioStatus.status === 'building' || studioStatus.status === 'queued'),
  );
  const panelTitle =
    studioStatus?.builder === 'self' ? t('studioShell.selfAgentTitle') : t('studioShell.assistantTitle');

  const collapsePanel = useCallback(() => setStageMaximized(true), [setStageMaximized]);
  const collapseToggle = isCompact ? null : <StudioPanelCollapse onClick={collapsePanel} />;

  const split = useStudioPanelSplit({
    containerRef: workspaceGridRef,
    mode,
    editSubTab: activeEditSubTab,
    onCollapse: collapsePanel,
  });

  useStudioShortcuts({
    ...modeAccess,
    disabled: Boolean(submitConfirm || saveGuard || theaterOpen || drawerOpen || isPlayPosture),
    stageMaximized,
    onToggleCommandPalette: () => setCommandPaletteOpen((open) => !open),
    onModeChange: handleModeChange,
    onRestoreStage: () => setStageMaximized(false),
  });

  const workspaceGridClass = workspaceClassName(mode, stageMaximized, split.dragging);

  const workspaceStyle: CSSProperties | undefined =
    !isCompact && !stageMaximized && split.currentWidth !== null && split.isCustomWidth
      ? ({ '--studio-right-width': `${split.currentWidth}px` } as CSSProperties)
      : undefined;

  const showSplitter = !isCompact && !stageMaximized && mode !== 'manage';

  return (
    <StudioComposerDraftProvider>
      <div className="studio-shell" data-testid="studio-shell">
        <StudioHeader
          title={game.title}
          slug={game.slug}
          {...modeAccess}
          isOwner={isOwner}
          mode={mode}
          onModeChange={handleModeChange}
          snapshot={snapshot}
          nextStep={deriveStudioNextStep(snapshot, studioStatus, isOwner)}
          onStatusAction={handleStatusAction}
          submitEnabled={submitEnabled}
          submitDisabledReason={editorMode ? editDisabledReason : null}
          submitBusy={submitBusy}
          onClickSubmit={openSubmitConfirm}
          onClickPlayPublic={() => setTheaterOpen(true)}
          shareSlot={shareSlot}
          onHome={() => guardedNavigate('/')}
          onStudio={() => guardedNavigate('/studio')}
          onOpenMobileDrawer={() => setDrawerOpen(true)}
          drawerHasBadge={hasPendingInboxes}
          isCompact={isCompact}
          onNavigate={guardedNavigate}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        />

        {abandonNotice ? <StudioAbandonNotice title={abandonNotice} onDismiss={onDismissAbandonNotice} /> : null}

        {!isCompact && (!showProjectRail || rail.railCollapsed) ? (
          <div className="studio-pinned-inboxes" data-testid="studio-pinned-inboxes" hidden={!hasPendingInboxes}>
            {inviteInboxesNode}
          </div>
        ) : null}

        {isCompact && !drawerOpen ? <div hidden>{inviteInboxesNode}</div> : null}

        <div className="studio-workspace">
          {!isCompact && showProjectRail ? (
            <StudioProjectRail rail={rail} inboxes={inviteInboxesNode} renderShelf={renderShelf} />
          ) : null}

          <div className="studio-main">
            <div
              ref={workspaceGridRef}
              className={workspaceGridClass}
              data-mode={mode}
              data-edit-subtab={mode === 'edit' ? activeEditSubTab : undefined}
              data-testid={mode === 'build' ? 'studio-build-pane' : undefined}
              style={workspaceStyle}
            >
              <div className="studio-stage-pane" hidden={mode === 'manage'}>
                <div className="studio-stage-box">{stageNode}</div>
              </div>

              {showSplitter ? (
                <StudioSplitter
                  label={t('studioShell.resizePanels')}
                  testId="studio-panel-splitter"
                  value={split.currentWidth ?? undefined}
                  onPointerDown={split.onSplitterPointerDown}
                  onKeyDown={split.onSplitterKeyDown}
                  onReset={split.resetCurrentSplit}
                />
              ) : null}

              {mode === 'build' ? (
                <aside className="studio-side-panel" aria-label={panelTitle} hidden={stageMaximized}>
                  <header className="studio-side-head">
                    <h3 className="studio-side-title" data-testid="studio-side-title">
                      {panelTitle}
                    </h3>
                    {collapseToggle}
                  </header>
                  <StudioBuildBanner
                    game={game}
                    status={studioStatus}
                    token={mediaToken}
                    snapshot={snapshot}
                    onSwitchToPlatform={onSwitchToPlatform}
                    onSendErrorsToOwnAgent={() => onPrefillChat(t('studioShell.sendErrorsPrompt'))}
                    onFixWithAssistant={() => onPrefillChat(t('studioShell.fixGatePrompt'))}
                    onOpenManageRemoval={() => openTab('details', 'settings')}
                    onOpenMedia={() => openTab('details', 'versions')}
                    onAbandoned={onRemoved}
                    onRetried={() => pokeStudioStatus(mediaToken, i18n.language)}
                  />
                  <div className="studio-side-body">{threadNode}</div>
                </aside>
              ) : editorMode ? (
                <div className="studio-edit-pane-slot" hidden={stageMaximized}>
                  <StudioEditPane
                    key={game.slug ?? game.token}
                    game={game}
                    isCode={mode === 'code'}
                    subTab={activeEditSubTab}
                    hasBoard={editHasBoard}
                    onHasBoardChange={setEditHasBoard}
                    panelAction={collapseToggle}
                    onSelectSubTab={handleSelectEditSubTab}
                    editorPushRef={editorPushRef}
                    editorController={editorController}
                    onOpenPlaytest={onOpenPlaytest}
                    onOpenCode={modeAccess.canCode ? () => handleModeChange('code') : undefined}
                    onBackToBuild={() => handleModeChange('build')}
                    onAskAssistantForSliders={() => {
                      onPrefillChat(t('studioShell.askSlidersPrompt'));
                      setStageMaximized(false);
                      openTab('thread');
                    }}
                    pendingCodeActions={pendingCodeActions}
                    onPendingCodeActionsConsumed={onPendingCodeActionsConsumed}
                    onPreviewReady={onPreviewReady}
                    onActionsMenuCancelled={onActionsMenuCancelled}
                    editHandleRef={editHandleRef}
                    onCanPublishChange={setEditCanPublish}
                    onDisabledReasonChange={setEditDisabledReason}
                    onEditorPublishStateChange={handleEditorPublishStateChange}
                    isPlatformAgentActive={isPlatformAgentActive}
                    hasPendingChanges={editCanPublish}
                  />
                </div>
              ) : (
                <StudioManagePanel
                  key={game.slug ?? game.token}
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
                  onOpenBuild={() => openTab('thread')}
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
              {stageMaximized && !isCompact ? (
                <StudioCollapsedPanel
                  label={editorMode ? t(mode === 'code' ? 'studioShell.modeCode' : 'studioShell.modeEdit') : panelTitle}
                  onExpand={() => setStageMaximized(false)}
                />
              ) : null}
            </div>
          </div>
        </div>

        <StudioMobileTabs mode={mode} {...modeAccess} onModeChange={handleModeChange} />

        <StudioMobileDrawer
          isOpen={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onNavigateHome={() => guardedNavigate('/')}
          shelfContent={renderShelf()}
          inviteInboxes={isCompact && drawerOpen ? inviteInboxesNode : null}
        />

        <StudioCommandPalette
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          games={shelfGames}
          activeGameToken={game.token}
          {...modeAccess}
          canPlayPublic={snapshot.canPlayPublic}
          isStageMaximized={stageMaximized}
          isRailCollapsed={rail.railCollapsed}
          showProjectRail={showProjectRail && !isCompact}
          onSelectGame={guardedSelectGame}
          onModeChange={handleModeChange}
          onOpenManageTab={(next) => void guardAndRun(() => openTab('details', next))}
          onPlayAndNote={() => {
            if (mode === 'manage') openTab('thread');
            onOpenPlaytest();
          }}
          onPlayPublic={() => setTheaterOpen(true)}
          onToggleMaximizeStage={() => setStageMaximized(!stageMaximized)}
          onToggleRail={rail.toggleRail}
          onOpenSettings={() => openAccountSettings('profile')}
          onNewGame={() => guardedNavigate('/create')}
        />

        <StudioShellDialogs
          title={game.title}
          snapshot={snapshot}
          submitConfirmOpen={Boolean(submitConfirm)}
          submitTarget={submitConfirm?.target}
          submitTag={submitConfirm?.tag}
          submitChanges={submitConfirm?.changes}
          submitBusy={submitBusy}
          submitWaiting={submitWaiting}
          submitError={submitError}
          onConfirmSubmit={() => void confirmSubmit()}
          onCloseSubmit={closeSubmitConfirm}
          saveGuard={saveGuard}
          onStay={onStay}
          onLeaveWithoutSaving={onLeaveWithoutSaving}
          onRetry={onRetry}
          onLoadLatest={onLoadLatest}
          onKeepMine={onKeepMine}
          theaterOpen={theaterOpen}
          publicPlaySlug={publicPlaySlug}
          stageRawHtml={stageRawHtml}
          stageOrientation={stageOrientation}
          onCloseTheater={() => setTheaterOpen(false)}
        />
      </div>
    </StudioComposerDraftProvider>
  );
}
