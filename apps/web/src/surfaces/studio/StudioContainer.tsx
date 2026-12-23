import { useEffect, useState, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioTab } from '../../core/router.js';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { GameHealth } from '../../healthApi.js';
import { PixelIcon } from '../../PixelIcon.js';
import { stageCheckVerdict } from '../../stageCheckVerdict.js';
import type { StudioGame, StudioScorecard } from '../../studioApi.js';
import type { StudioShelfFilter, StudioShelfGame } from '../../studioShelf.js';
import { handoffToPlatform, type SubmissionStatus } from '../../submissionApi.js';
import type { UseStageSourceResult } from '../../useStageSource.js';
import type { CodeActionsMode } from './CodeActionsMenu.js';
import type { ComposerDraft } from './FeedbackPanel.js';
import { StudioHeadShareButton } from './StudioHeadShareButton.js';
import type { StudioManageTab } from './StudioManagePanel.js';
import { StudioJournalCreatorProvider } from './StudioPlayJournal.js';
import { isAgentPanelOpen } from './studioManageTabs.js';
import { useStudioPanelCollapse } from './useStudioRail.js';
import { StudioShelfControls, StudioShelfList } from './StudioShelf.js';
import { StudioRecentVersions } from './StudioRecentVersions.js';
import { StudioShotToasts } from './StudioShotToasts.js';
import { StudioStage, type StagePosture, type StageStatus } from './StudioStage.js';
import { StudioStageCard } from './StudioStageCard.js';
import { StudioEmptyShell } from './StudioEmptyShell.js';
import { StudioShell } from './StudioShell.js';
import { pokeStudioStatus } from './studioStatusStore.js';
import { SubmissionStatusView } from './SubmissionStatusView.js';
import { createStudioRemovalHandlers } from './studioRemovalHandlers.js';

export type StudioShelfPaging = {
  hasMore: boolean;
  pending: boolean;
  failed: boolean;
  loadMore: () => void;
};

export type StudioContainerProps = {
  activeGame: StudioShelfGame | null;
  shelfPending: boolean;
  shelfError: string | null;
  missingGame: boolean;
  shelfPages: StudioShelfPaging;
  games: readonly StudioGame[];
  shelfGames: StudioShelfGame[];
  visibleGames: StudioShelfGame[];
  shelfListEmptyLabel: string;
  studioStatus: SubmissionStatus | null;
  userHandle?: string | null;
  selected: string | null;
  selectedRef: MutableRefObject<string | null>;
  setSelected: Dispatch<SetStateAction<string | null>>;
  setGames: Dispatch<SetStateAction<StudioGame[]>>;
  applyShelfPage: Parameters<typeof createStudioRemovalHandlers>[0]['applyShelfPage'];
  abandonNotice: string | null;
  setAbandonNotice: (title: string | null) => void;
  drawerOpen: boolean;
  setDrawerOpen: Dispatch<SetStateAction<boolean>>;
  tab: StudioTab;
  manageTab?: StudioManageTab;
  onManageTabChange?: (next: StudioManageTab) => void;
  openTab: (next: StudioTab, managePane?: StudioManageTab) => void;
  selectGame: (token: string) => void;
  onNavigate: (path: string) => void;
  onPlay: (slug: string) => void;
  onRetryConcept?: (concept: string) => void;
  shelfIsDrawer: boolean;
  stageSource: UseStageSourceResult;
  stageStatus: StageStatus;
  playtestGame: StudioShelfGame | null;
  playtestPublished: boolean;
  posture: StagePosture;
  setPosture: Dispatch<SetStateAction<StagePosture>>;
  setStageStatus: (status: StageStatus) => void;
  setChatDraft: (draft: ComposerDraft | null) => void;
  chatDraft: ComposerDraft | null;
  setNewerStageWaiting: (waiting: boolean) => void;
  newerStageWaiting: boolean;
  setHandoffToken: (token: string | null) => void;
  handoffToken: string | null;
  editorPushRef: MutableRefObject<EditorContentPush | null>;
  editorController: EditorControllerState | null;
  setEditorController: (controller: EditorControllerState | null) => void;
  setShownStageVersion: (version: string | null) => void;
  threadToken: string | null;
  canShare: boolean;
  shareMenuOpen: boolean;
  setShareMenuOpen: Dispatch<SetStateAction<boolean>>;
  shareContainerRef: MutableRefObject<HTMLDivElement | null>;
  shareTitle: string;
  shareIsLive: boolean;
  shelfSearchId: string;
  shelfSearchRef: MutableRefObject<HTMLInputElement>;
  shelfQuery: string;
  setShelfQuery: (q: string) => void;
  shelfFilter: StudioShelfFilter;
  setShelfFilter: (f: StudioShelfFilter) => void;
  attentionCount: number;
  liveCount: number;
  shelfSummaryCount: number;
  posterBySlug?: ReadonlyMap<string, string>;
  thumbByToken?: ReadonlyMap<string, string>;
  inviteInboxes: ReactNode;
  hasPendingInboxes: boolean;
  selectedHealth: GameHealth | null;
  days: number;
  setDays: (d: number) => void;
  healthDays: string[] | null;
  truncated: boolean;
  selectedScorecard: StudioScorecard | null;
  activePreviewVersion: string | null;
  setActivePreviewVersion: (v: string | null) => void;
  playingVersion: string | null;
  pendingCodeActions: { mode: CodeActionsMode; nonce: number } | null;
  setPendingCodeActions: (v: { mode: CodeActionsMode; nonce: number } | null) => void;
  handleCodeActionsMenuCancelled: () => void;
};

export function StudioContainer({ props: p }: { props: StudioContainerProps }) {
  const {
    activeGame,
    shelfPending,
    shelfError,
    missingGame,
    shelfPages,
    games,
    shelfGames,
    visibleGames,
    shelfListEmptyLabel,
    studioStatus,
    userHandle,
    selected,
    selectedRef,
    setSelected,
    setGames,
    applyShelfPage,
    abandonNotice,
    setAbandonNotice,
    drawerOpen,
    setDrawerOpen,
    tab: routeTab,
    manageTab,
    onManageTabChange,
    openTab,
    selectGame,
    onNavigate,
    onPlay,
    onRetryConcept,
    shelfIsDrawer,
    stageSource,
    stageStatus,
    playtestGame,
    playtestPublished,
    posture,
    setPosture,
    setStageStatus,
    setChatDraft,
    chatDraft,
    setNewerStageWaiting,
    newerStageWaiting,
    setHandoffToken,
    handoffToken,
    editorPushRef,
    editorController,
    setEditorController,
    setShownStageVersion,
    threadToken,
    canShare,
    shareMenuOpen,
    setShareMenuOpen,
    shareContainerRef,
    shareTitle,
    shareIsLive,
    shelfSearchId,
    shelfSearchRef,
    shelfQuery,
    setShelfQuery,
    shelfFilter,
    setShelfFilter,
    attentionCount,
    liveCount,
    shelfSummaryCount,
    posterBySlug,
    thumbByToken,
    inviteInboxes,
    hasPendingInboxes,
    selectedHealth,
    days,
    setDays,
    healthDays,
    truncated,
    selectedScorecard,
    activePreviewVersion,
    setActivePreviewVersion,
    playingVersion,
    pendingCodeActions,
    setPendingCodeActions,
    handleCodeActionsMenuCancelled,
  } = p;
  const { t, i18n } = useTranslation();
  const [localManageTab, setLocalManageTab] = useState<StudioManageTab>('overview');
  const [theaterOpen, setTheaterOpen] = useState(false);
  const [stageMaximized, setStageMaximized] = useStudioPanelCollapse();
  const resolvedManageTab = manageTab ?? localManageTab;
  const handleManageTab = onManageTabChange ?? setLocalManageTab;
  const agentOpen = isAgentPanelOpen(routeTab, manageTab);
  const tab = agentOpen ? 'thread' : routeTab;

  useEffect(() => {
    setTheaterOpen(false);
    // Phones have no strip to bring the panel back.
    if (shelfIsDrawer) setStageMaximized(false);
    setLocalManageTab('overview');
  }, [activeGame?.token, shelfIsDrawer, setStageMaximized]);

  useEffect(() => {
    if (!theaterOpen) return;
    setShareMenuOpen(false);
    document.body.classList.add('player-open');
    return () => document.body.classList.remove('player-open');
  }, [theaterOpen, setShareMenuOpen]);

  const shelfCountLabel =
    visibleGames.length < shelfSummaryCount
      ? t('studioPanel.shelf.countTruncated', { shown: visibleGames.length, total: shelfSummaryCount })
      : t('studioPanel.shelf.count', { count: shelfSummaryCount });

  const renderShelfSidebar = (onSelect: (token: string) => void, onNewGame: () => void, railAction?: ReactNode) => (
    <>
      <div className="studio-shelf-bar">
        <span className="studio-shelf-count">{shelfCountLabel}</span>
        {railAction}
      </div>
      <button type="button" className="studio-shelf-new" data-testid="studio-new-game" onClick={onNewGame}>
        <PixelIcon name="sparkle" size={12} />{' '}
        <span className="studio-shelf-new-label">{t('studioPanel.shelf.newGame')}</span>
      </button>
      <StudioShelfControls
        searchInputId={shelfSearchId}
        searchRef={shelfSearchRef}
        query={shelfQuery}
        filter={shelfFilter}
        showTools={shelfGames.length > 1}
        attentionCount={attentionCount}
        liveCount={liveCount}
        totalCount={shelfSummaryCount}
        partial={shelfGames.length < shelfSummaryCount}
        onQueryChange={setShelfQuery}
        onFilterChange={setShelfFilter}
        onSelectFirst={() => {
          const first = visibleGames[0];
          if (first) onSelect(first.token);
        }}
      />
      <StudioShelfList
        games={visibleGames}
        allGames={shelfGames}
        selected={selected}
        locale={i18n.language}
        emptyLabel={shelfListEmptyLabel}
        posterBySlug={posterBySlug}
        thumbByToken={thumbByToken}
        onSelect={onSelect}
      />
      {shelfPages.hasMore ? (
        <div className="studio-shelf-truncated" data-testid="studio-shelf-load-more">
          {shelfPages.pending ? (
            <p role="status">{t('studioPanel.shelf.loadingMore')}</p>
          ) : (
            <>
              {shelfPages.failed ? <p role="alert">{t('studioPanel.shelf.loadMoreError')}</p> : null}
              <button type="button" className="studio-shelf-filter" onClick={shelfPages.loadMore}>
                {t('studioPanel.shelf.loadMore')}
              </button>
            </>
          )}
        </div>
      ) : null}
    </>
  );

  if (shelfPending || shelfError || !activeGame) {
    return (
      <StudioEmptyShell
        shelfPending={shelfPending}
        shelfError={shelfError}
        missingGame={missingGame}
        hasGames={shelfGames.length > 0}
        isCompact={shelfIsDrawer}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
        hasPendingInboxes={hasPendingInboxes}
        abandonNotice={abandonNotice}
        onDismissAbandonNotice={() => setAbandonNotice(null)}
        shelfSidebarNode={renderShelfSidebar(
          (token) => {
            setDrawerOpen(false);
            selectGame(token);
          },
          () => {
            setDrawerOpen(false);
            onNavigate('/create');
          },
        )}
        inviteInboxesNode={inviteInboxes}
        onNavigate={onNavigate}
      />
    );
  }

  const { onRemoved, onLeftGame, onDraftSharedChange, onUnpublished } = createStudioRemovalHandlers({
    activeGame,
    games,
    selectedRef,
    setSelected,
    setGames,
    applyShelfPage,
    setAbandonNotice,
    onNavigate,
  });

  const shareSlot = canShare ? (
    <StudioHeadShareButton
      activeGame={activeGame}
      shareContainerRef={shareContainerRef}
      shareMenuOpen={shareMenuOpen}
      setShareMenuOpen={setShareMenuOpen}
      shareTitle={shareTitle}
      shareIsLive={shareIsLive}
      setGames={setGames}
    />
  ) : null;

  const showAssemblingCard =
    stageStatus.kind === 'empty' &&
    !stageSource.html &&
    studioStatus &&
    studioStatus.status !== 'published' &&
    studioStatus.status !== 'abandoned' &&
    studioStatus.status !== 'needs_changes';

  const activeCoverUrl =
    (activeGame.slug ? posterBySlug?.get(activeGame.slug) : undefined) ?? thumbByToken?.get(activeGame.token) ?? null;

  const onReverted = (result: { version: string; token?: string }) => {
    if (selectedRef.current !== activeGame.token) return;
    setActivePreviewVersion(null);
    if (result.token) setHandoffToken(result.token);
    openTab('thread');
  };

  const stageNode = (
    <>
      <StudioStage
        key={playtestGame?.token ?? activeGame.token}
        token={playtestGame?.token ?? activeGame.token}
        title={activeGame.title}
        slug={activeGame.slug ?? undefined}
        editable={activeGame.editable}
        journalEnabled={studioStatus?.builder === 'platform'}
        published={playtestPublished}
        source={stageSource}
        posture={posture}
        onPostureChange={setPosture}
        covered={theaterOpen || drawerOpen}
        editing={tab === 'edit' || tab === 'code'}
        stageHidden={tab === 'details'}
        coverUrl={activeCoverUrl}
        assembling={Boolean(showAssemblingCard)}
        isStageMaximized={stageMaximized}
        onToggleStageMaximized={() => setStageMaximized(!stageMaximized)}
        telemetryEnabled={!theaterOpen}
        onStatusChange={setStageStatus}
        onFixIt={(message) => {
          setChatDraft({ text: t('studioPanel.stage.fixItPrompt', { message }), seq: Date.now() });
          if (routeTab !== 'thread') openTab('thread');
        }}
        onNewerStageWaiting={setNewerStageWaiting}
        onImproved={(newToken) => setHandoffToken(newToken)}
        editorPushRef={editorPushRef}
        onEditorControllerChange={setEditorController}
        publishedAt={activeGame.publishedAt ?? activeGame.livePublishedAt}
        deliveryInGate={Boolean(studioStatus?.gateProgress)}
        newerStageWaiting={newerStageWaiting}
        versionsSlot={
          tab === 'thread' && studioStatus?.slug ? (
            <StudioRecentVersions
              status={studioStatus}
              publishedVersion={shareIsLive ? activeGame.publishedVersion : undefined}
              previewVersion={activePreviewVersion}
              onSelectPreviewVersion={setActivePreviewVersion}
              onReverted={onReverted}
              onOpenAll={() => openTab('details', 'versions')}
            />
          ) : null
        }
        checkVerdict={(version) => stageCheckVerdict(studioStatus, version)}
        onShownVersionChange={setShownStageVersion}
      />
      {showAssemblingCard ? <StudioStageCard status={studioStatus} /> : null}
      {tab === 'thread' && posture === 'watch' && !theaterOpen ? (
        <StudioShotToasts
          token={threadToken ?? activeGame.token}
          placement="near-play"
          onOpenMedia={() => openTab('details', 'versions')}
        />
      ) : null}
    </>
  );

  const threadNode = (
    <SubmissionStatusView
      key={threadToken ?? activeGame.token}
      token={threadToken ?? activeGame.token}
      embedded
      draft={chatDraft}
      onDraftConsumed={() => setChatDraft(null)}
      justHandedOff={handoffToken != null}
      onImproved={(newToken) => setHandoffToken(newToken)}
      onPlaytest={() => setPosture('play')}
      onOpenConnect={() => openTab('details', 'cli')}
      onRetry={
        onRetryConcept
          ? (concept) => {
              onRetryConcept(concept);
              onNavigate('/create');
            }
          : undefined
      }
    />
  );

  return (
    <StudioJournalCreatorProvider gameKey={selected}>
      <StudioShell
        game={activeGame}
        shelfGames={shelfGames}
        studioStatus={studioStatus}
        userHandle={userHandle}
        tab={tab}
        agentOpen={agentOpen}
        openTab={openTab}
        onSelectGame={selectGame}
        onNavigate={onNavigate}
        onPlay={onPlay}
        isCompact={shelfIsDrawer}
        stageHasHtml={Boolean(stageSource.html)}
        stageRawHtml={stageSource.rawHtml}
        stageOrientation={stageSource.orientation}
        stageNode={stageNode}
        threadNode={threadNode}
        renderShelfSidebar={renderShelfSidebar}
        inviteInboxesNode={inviteInboxes}
        hasPendingInboxes={hasPendingInboxes}
        shareSlot={shareSlot}
        health={selectedHealth}
        days={days}
        healthDays={healthDays}
        truncated={truncated}
        scorecard={selectedScorecard}
        onDaysChange={setDays}
        onOpenPlaytest={() => setPosture('play')}
        onSelectPreviewVersion={setActivePreviewVersion}
        activePreviewVersion={activePreviewVersion}
        playingVersion={playingVersion}
        onReverted={onReverted}
        onSwitchToPlatform={async () => {
          const targetToken = threadToken ?? activeGame.token;
          await handoffToPlatform(targetToken);
          pokeStudioStatus(targetToken, i18n.language);
          openTab('thread');
        }}
        onDraftSharedChange={onDraftSharedChange}
        onUnpublished={onUnpublished}
        onRemoved={onRemoved}
        onLeftGame={onLeftGame}
        editorPushRef={editorPushRef}
        editorController={editorController}
        pendingCodeActions={pendingCodeActions}
        onPendingCodeActionsConsumed={() => setPendingCodeActions(null)}
        onPreviewReady={stageSource.pushPreview}
        onActionsMenuCancelled={handleCodeActionsMenuCancelled}
        onPrefillChat={(text) => setChatDraft({ text, seq: Date.now() })}
        mediaToken={threadToken ?? activeGame.token}
        abandonNotice={abandonNotice}
        onDismissAbandonNotice={() => setAbandonNotice(null)}
        manageTab={resolvedManageTab}
        onManageTabChange={handleManageTab}
        theaterOpen={theaterOpen}
        onTheaterOpenChange={setTheaterOpen}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
        stageMaximized={stageMaximized}
        onStageMaximizedChange={setStageMaximized}
        isPlayPosture={posture === 'play'}
      />
    </StudioJournalCreatorProvider>
  );
}
