import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { playPath } from '../../core/router.js';
import { recordStudioModeOpened } from '../../visitTelemetry.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';
import { createStatusActionHandler, deriveStudioNextStep } from './studioNextStep.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { StudioBuildPane } from './StudioBuildPane.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';
import { StudioComposerDraftProvider } from './StudioComposerDraftContext.js';
import { StudioEditPane } from './StudioEditPane.js';
import { StudioHeader } from './StudioHeader.js';
import { hasStudioHome, STUDIO_LIBRARY_PATH } from './studioHomeMatters.js';
import { StudioOwnEditorTip } from './StudioOwnEditorTip.js';
import { StudioShellPublish } from './StudioShellPublish.js';
import { StudioRail } from './StudioRail.js';
import { StudioToastHost } from './StudioToast.js';
import { versionNumber } from './studioVersions.js';
import { useStudioMenuSignals } from './studioMenuSignals.js';
import { useAcceptedVersion } from './useAcceptedVersion.js';
import { shelfKey } from './studioShelfPrefs.js';
import { StudioAbandonNotice, StudioMobileTabs } from './StudioMobileTabs.js';
import { StudioShellDialogs } from './StudioShellDialogs.js';
import { isEditorMode, isPageMode, modeForStudioTab, tabForStudioMode, workspaceClassName } from './studioModes.js';
import { StatsSection, type StudioStatsView } from './StudioStatsSection.js';
import { studioModeAccess } from './studioTabs.js';
import type { StudioShellProps } from './studioShellTypes.js';
import type { StudioEditSubTab, StudioEditHandle } from './studioEditHandle.js';
import { StudioPanelCollapse, StudioSplitter } from './StudioPanels.js';
import { useStudioPanelSplit } from './useStudioPanelSplit.js';
import { useStudioSaveGuard } from './useStudioSaveGuard.js';
import { useStudioShortcuts } from './useStudioShortcuts.js';
import { useStudioSubmitConfirm } from './useStudioSubmitConfirm.js';
import './studio-banners.css';
import './studio-shell.css';
import './studio-mobile.css';
import './studio-theme.css';

export function StudioShell({
  game,
  shelfGames,
  studioStatus,
  userHandle,
  tab,
  openTab,
  onSelectGame,
  onNavigate,
  isCompact,
  stageOrientation,
  stageNode,
  threadNode,
  coverOf,
  inviteInboxesNode,
  hasPendingInboxes,
  shareSlot,
  leaveEditRef,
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
  stageMaximized: controlledStageMaximized,
  onStageMaximizedChange,
  isPlayPosture = false,
  playing = false,
  agentOpen = false,
}: StudioShellProps) {
  const { t, i18n } = useTranslation();
  const mode = modeForStudioTab(tab);
  const editorMode = isEditorMode(mode);
  const [editSubTab, setEditSubTab] = useState<StudioEditSubTab>('params');
  const [editHasBoard, setEditHasBoard] = useState(false);
  const [localManageTab, setLocalManageTab] = useState<StudioManageTab>('overview');
  const [statsView, setStatsView] = useState<StudioStatsView>('traffic');
  const [localTheaterOpen, setLocalTheaterOpen] = useState(false);
  const [localStageMaximized, setLocalStageMaximized] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const manageTab = controlledManageTab ?? localManageTab;
  const setManageTab = onManageTabChange ?? setLocalManageTab;
  const theaterOpen = controlledTheaterOpen ?? localTheaterOpen;
  const setTheaterOpen = onTheaterOpenChange ?? setLocalTheaterOpen;
  const stageMaximized = (controlledStageMaximized ?? localStageMaximized) && (mode === 'build' || mode === 'edit');
  const setStageMaximized = onStageMaximizedChange ?? setLocalStageMaximized;
  const [editCanPublish, setEditCanPublish] = useState(false);
  const [editDisabledReason, setEditDisabledReason] = useState<string | null>(null);
  const editHandleRef = useRef<StudioEditHandle | null>(null);
  const workspaceGridRef = useRef<HTMLDivElement | null>(null);
  const { saveGuard, guardAndRun, onStay, onLeaveWithoutSaving, onRetry, onLoadLatest, onKeepMine } =
    useStudioSaveGuard(editorMode, editHandleRef);

  useEffect(() => {
    if (!leaveEditRef) return undefined;
    leaveEditRef.current = (action) => void guardAndRun(action);
    return () => {
      leaveEditRef.current = null;
    };
  }, [leaveEditRef, guardAndRun]);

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
  const modeAccess = studioModeAccess(game);

  const isOwner = game.viewerRole !== 'editor';
  const snapshot = useMemo(
    () =>
      deriveStudioPublishSnapshot({
        game,
        status: studioStatus,
        userHandle,
        mode,
      }),
    [game, studioStatus, userHandle, mode],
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

  const submit = useStudioSubmitConfirm({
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
    submit: isOwner ? submit.openSubmitConfirm : null,
    askForFix: () => onPrefillChat(t('studioShell.fixGatePrompt')),
    openTab: (next, pane) => {
      setStageMaximized(false);
      void guardAndRun(() => openTab(next, pane));
    },
  });

  const publicPlaySlug = snapshot.catalogLive && game.slug ? game.slug : undefined;

  const guardedSelectGame = useCallback(
    (token: string) => {
      if (token !== game.token) void guardAndRun(() => onSelectGame(token));
    },
    [game.token, guardAndRun, onSelectGame],
  );

  const nextStep = deriveStudioNextStep(snapshot, studioStatus, isOwner);
  const newest = studioStatus?.recentBuilds?.[0]?.version ?? null;
  const [acceptedVersion, setAccepted] = useAcceptedVersion(shelfKey(game));
  const accepted = newest !== null && acceptedVersion === newest;
  const signals = useStudioMenuSignals({ game, nextStep, accepted, health });
  const newestNumber = versionNumber(studioStatus, newest);
  // A public game has news once something is ahead of it.
  const hasNews = snapshot.kind !== 'published' || (editorMode && editCanPublish);
  const playNewest = () => {
    // Unsaved edits get their dialog before Edit goes away.
    void guardAndRun(() => {
      if (activePreviewVersion) onSelectPreviewVersion(null);
      if (mode !== 'build') openTab('thread');
      onOpenPlaytest();
    });
  };

  const isPlatformAgentActive = Boolean(
    studioStatus &&
    studioStatus.builder !== 'self' &&
    (studioStatus.status === 'building' || studioStatus.status === 'queued'),
  );

  // Opening the own-agent panel unfolds the side panel that holds it.
  useEffect(() => {
    if (agentOpen) setStageMaximized(false);
  }, [agentOpen, setStageMaximized]);
  const collapsePanel = useCallback(() => setStageMaximized(true), [setStageMaximized]);
  const collapseToggle = isCompact || mode === 'code' ? null : <StudioPanelCollapse onClick={collapsePanel} />;

  const split = useStudioPanelSplit({
    containerRef: workspaceGridRef,
    mode,
    editSubTab: activeEditSubTab,
    onCollapse: collapsePanel,
  });

  useStudioShortcuts({
    ...modeAccess,
    disabled: Boolean(submit.submitConfirm || saveGuard || theaterOpen || isPlayPosture),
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

  const showSplitter = !isCompact && !stageMaximized && !isPageMode(mode);

  return (
    <StudioComposerDraftProvider>
      <div className={`studio-shell${playing ? ' is-playing' : ''}`} data-testid="studio-shell">
        {isCompact ? null : (
          <StudioRail
            games={shelfGames}
            activeToken={game.token}
            place="game"
            coverOf={coverOf}
            onSelectGame={guardedSelectGame}
            onSearch={() => setCommandPaletteOpen(true)}
            onNavigate={guardedNavigate}
          />
        )}
        <div className="studio-column">
          <StudioHeader
            title={game.title}
            slug={game.slug}
            {...modeAccess}
            isOwner={isOwner}
            mode={mode}
            signals={signals.modes}
            onModeChange={handleModeChange}
            snapshot={snapshot}
            nextStep={nextStep}
            onStatusAction={handleStatusAction}
            hasNews={hasNews}
            submitBusy={submit.submitBusy}
            onPublish={submit.openSubmitConfirm}
            onOpenGamePage={() => game.slug && guardedNavigate(playPath(game.slug))}
            shareSlot={shareSlot}
            onSearch={() => setCommandPaletteOpen(true)}
            onBack={() => guardedNavigate(hasStudioHome(shelfGames) ? '/studio' : STUDIO_LIBRARY_PATH)}
            isCompact={isCompact}
          />

          {abandonNotice ? <StudioAbandonNotice title={abandonNotice} onDismiss={onDismissAbandonNotice} /> : null}

          <div className="studio-pinned-inboxes" data-testid="studio-pinned-inboxes" hidden={!hasPendingInboxes}>
            {inviteInboxesNode}
          </div>

          <div className="studio-workspace">
            <div className="studio-main">
              <div
                ref={workspaceGridRef}
                className={workspaceGridClass}
                data-mode={mode}
                data-edit-subtab={mode === 'edit' ? activeEditSubTab : undefined}
                data-testid={mode === 'build' ? 'studio-build-pane' : undefined}
                style={workspaceStyle}
              >
                <div className="studio-stage-pane" hidden={isPageMode(mode)}>
                  <div className="studio-stage-box">{stageNode}</div>
                  {mode === 'code' && !isCompact ? (
                    <StudioOwnEditorTip onOpenGuide={() => void guardAndRun(() => openTab('details', 'cli'))} />
                  ) : null}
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
                  <StudioBuildPane
                    game={game}
                    status={studioStatus}
                    token={mediaToken}
                    snapshot={snapshot}
                    nextStep={nextStep}
                    accepted={accepted}
                    onPublish={submit.openSubmitConfirm}
                    onUndoAccept={() => setAccepted(null)}
                    hidden={stageMaximized}
                    agentOpen={agentOpen}
                    onAgentOpenChange={(open) => (open ? openTab('details', 'cli') : openTab('thread'))}
                    collapseToggle={collapseToggle}
                    threadNode={threadNode}
                    onSwitchToPlatform={onSwitchToPlatform}
                    onPrefillChat={onPrefillChat}
                    onAbandoned={onRemoved}
                  />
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
                        void guardAndRun(() => {
                          onPrefillChat(t('studioShell.askSlidersPrompt'));
                          setStageMaximized(false);
                          openTab('thread');
                        });
                      }}
                      pendingCodeActions={pendingCodeActions}
                      onPendingCodeActionsConsumed={onPendingCodeActionsConsumed}
                      onPreviewReady={onPreviewReady}
                      onActionsMenuCancelled={onActionsMenuCancelled}
                      editHandleRef={editHandleRef}
                      onCanPublishChange={setEditCanPublish}
                      onDisabledReasonChange={setEditDisabledReason}
                      onEditorPublishStateChange={submit.handleEditorPublishStateChange}
                      isPlatformAgentActive={isPlatformAgentActive}
                      hasPendingChanges={editCanPublish}
                    />
                  </div>
                ) : mode === 'stats' ? (
                  <StatsSection
                    game={game}
                    health={health}
                    days={days}
                    healthDays={healthDays}
                    truncated={truncated}
                    scorecard={scorecard}
                    onDaysChange={onDaysChange}
                    view={statsView}
                    onViewChange={setStatsView}
                  />
                ) : (
                  <StudioManagePanel
                    key={game.slug ?? game.token}
                    game={game}
                    cover={coverOf(game, 'large')}
                    newerNumber={hasNews ? newestNumber : null}
                    mediaToken={mediaToken}
                    activeTab={manageTab}
                    signals={signals.manage}
                    onTabChange={setManageTab}
                    onOpenPlaytest={playNewest}
                    onSelectPreviewVersion={onSelectPreviewVersion}
                    activePreviewVersion={activePreviewVersion}
                    playingVersion={playingVersion}
                    onReverted={onReverted}
                    onNavigate={guardedNavigate}
                    onOpenPageStats={() => {
                      setStatsView('page');
                      openTab('stats');
                    }}
                    onDraftSharedChange={onDraftSharedChange}
                    onUnpublished={onUnpublished}
                    onRemoved={onRemoved}
                    onLeftGame={onLeftGame}
                    standalone
                  />
                )}
              </div>
            </div>
          </div>

          <StudioMobileTabs mode={mode} signals={signals.modes} {...modeAccess} onModeChange={handleModeChange} />
        </div>

        <StudioCommandPalette
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          games={shelfGames}
          activeGameToken={game.token}
          coverOf={coverOf}
          game={{
            ...modeAccess,
            canPlayPublic: snapshot.canPlayPublic,
            isStageMaximized: stageMaximized,
            onModeChange: handleModeChange,
            onOpenManageTab: (next) => void guardAndRun(() => openTab('details', next)),
            onPlayAndNote: playNewest,
            onPlayPublic: () => setTheaterOpen(true),
            onToggleMaximizeStage: () => setStageMaximized(!stageMaximized),
          }}
          onSelectGame={guardedSelectGame}
          onOpenLibrary={() => guardedNavigate(STUDIO_LIBRARY_PATH)}
          onOpenSettings={() => openAccountSettings('profile')}
          onNewGame={() => guardedNavigate('/create')}
        />
        <StudioToastHost />

        <StudioShellDialogs
          title={game.title}
          publishNode={
            <StudioShellPublish
              game={game}
              status={studioStatus}
              snapshot={snapshot}
              nextStep={nextStep}
              mediaToken={mediaToken}
              cover={coverOf(game, 'large')}
              editorMode={editorMode}
              editorBlocker={editDisabledReason}
              played={editorMode || accepted}
              submitEnabled={submitEnabled}
              submit={submit}
              onStatusAction={handleStatusAction}
              onPlay={playNewest}
              onEditPage={() => void guardAndRun(() => openTab('details', 'landing'))}
            />
          }
          saveGuard={saveGuard}
          onStay={onStay}
          onLeaveWithoutSaving={onLeaveWithoutSaving}
          onRetry={onRetry}
          onLoadLatest={onLoadLatest}
          onKeepMine={onKeepMine}
          theaterOpen={theaterOpen}
          publicPlaySlug={publicPlaySlug}
          stageOrientation={stageOrientation}
          onCloseTheater={() => setTheaterOpen(false)}
        />
      </div>
    </StudioComposerDraftProvider>
  );
}
