import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { releaseCover, releasesOf } from '../../releases.js';
import { studioPath } from '../../core/router.js';
import { stageCheckVerdict } from '../../stageCheckVerdict.js';
import { handoffToPlatform } from '../../submissionApi.js';
import { StudioHeadShareButton } from './StudioHeadShareButton.js';
import type { StudioManageTab } from './StudioManagePanel.js';
import { StudioJournalCreatorProvider } from './StudioPlayJournal.js';
import { isAgentPanelOpen } from './studioManageTabs.js';
import { useStudioPanelCollapse } from './useStudioPanelCollapse.js';
import { useAcceptedVersion } from './useAcceptedVersion.js';
import { shelfKey } from './studioShelfPrefs.js';
import { StudioFirstGame } from './StudioFirstGame.js';
import { StudioLibrary } from './StudioLibrary.js';
import { StudioReleaseView } from './StudioReleaseView.js';
import { StudioReviewSlotProvider } from './StudioReviewSlot.js';
import { showStudioToast } from './studioToastStore.js';
import { studioVersions, versionNumber } from './studioVersions.js';
import { StudioVersionStrip, StudioVersionTools } from './StudioVersionStrip.js';
import { StudioHome } from './StudioHome.js';
import { hasStudioHome } from './studioHomeMatters.js';
import { StudioStage } from './StudioStage.js';
import { StudioStageCard } from './StudioStageCard.js';
import { StudioEmptyShell } from './StudioEmptyShell.js';
import { StudioShell } from './StudioShell.js';
import { pokeStudioStatus } from './studioStatusStore.js';
import { SubmissionStatusView } from './SubmissionStatusView.js';
import { createStudioRemovalHandlers } from './studioRemovalHandlers.js';
import type { StudioContainerProps } from './studioContainerTypes.js';

export function StudioContainer({ props: p }: { props: StudioContainerProps }) {
  const {
    activeGame,
    shelfPending,
    shelfError,
    missingGame,
    requestedGame,
    shelfPages,
    games,
    shelfGames,
    studioStatus,
    userHandle,
    selected,
    selectedRef,
    setSelected,
    setGames,
    applyShelfPage,
    abandonNotice,
    setAbandonNotice,
    tab: routeTab,
    manageTab,
    onManageTabChange,
    openTab,
    selectGame,
    onNavigate,
    onPlay,
    onRetryConcept,
    isCompact,
    libraryOpen,
    shelfQuery,
    setShelfQuery,
    shelfSummaryCount,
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
    coverOf,
    catalogEntries,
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
    if (isCompact) setStageMaximized(false);
    setLocalManageTab('overview');
  }, [activeGame?.token, isCompact, setStageMaximized]);

  useEffect(() => {
    if (!theaterOpen) return;
    setShareMenuOpen(false);
    document.body.classList.add('player-open');
    return () => document.body.classList.remove('player-open');
  }, [theaterOpen, setShareMenuOpen]);

  const versions = useMemo(
    () => (activeGame ? studioVersions(threadToken ?? activeGame.token, studioStatus) : []),
    [activeGame, threadToken, studioStatus],
  );
  const [accepted, setAccepted] = useAcceptedVersion(activeGame ? shelfKey(activeGame) : '');
  const [reviewing, setReviewing] = useState(false);
  const leaveEditRef = useRef<((action: () => void) => void) | null>(null);
  const leaveEdit = (action: () => void) => (leaveEditRef.current ? leaveEditRef.current(action) : action());

  if (shelfPending || shelfError || !activeGame) {
    const releases = releasesOf(catalogEntries ?? [], userHandle);
    const release = releases.find((entry) => entry.slug === requestedGame);
    const canList = !shelfPending && !shelfError && !missingGame && shelfGames.length + releases.length > 0;
    const place = !canList || release ? 'none' : libraryOpen ? 'library' : hasStudioHome(shelfGames) ? 'home' : 'none';
    return (
      <StudioEmptyShell
        shelfPending={shelfPending}
        shelfError={shelfError}
        missingGame={missingGame && !release}
        games={shelfGames}
        place={place}
        isCompact={isCompact}
        coverOf={coverOf}
        abandonNotice={abandonNotice}
        onDismissAbandonNotice={() => setAbandonNotice(null)}
        onSelectGame={selectGame}
        onNavigate={onNavigate}
      >
        {release ? (
          <StudioReleaseView release={release} cover={releaseCover(release)} onNavigate={onNavigate} />
        ) : place === 'library' ? (
          <StudioLibrary
            games={shelfGames}
            releases={releases}
            onOpenRelease={(slug) => onNavigate(studioPath(slug))}
            totalGames={shelfSummaryCount}
            pages={shelfPages}
            coverOf={coverOf}
            query={shelfQuery}
            onQueryChange={setShelfQuery}
            onSelectGame={selectGame}
            onBack={isCompact && hasStudioHome(shelfGames) ? () => onNavigate('/studio') : undefined}
            onNewGame={() => onNavigate('/create')}
          />
        ) : place === 'home' ? (
          <StudioHome
            games={shelfGames}
            totalGames={shelfSummaryCount}
            hasMore={shelfPages.hasMore}
            coverOf={coverOf}
            invites={inviteInboxes}
            hasInvites={hasPendingInboxes}
            onNavigate={onNavigate}
          />
        ) : shelfGames.length === 0 ? (
          <StudioFirstGame
            catalogEntries={catalogEntries}
            invites={inviteInboxes}
            onCreate={(idea) => {
              onRetryConcept?.(idea);
              onNavigate('/create');
            }}
            onConnectAgent={() => onNavigate('/connect')}
            onPlayOthers={() => onNavigate('/')}
          />
        ) : null}
      </StudioEmptyShell>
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
      onInvite={
        activeGame.viewerRole === 'editor'
          ? undefined
          : () => {
              setShareMenuOpen(false);
              leaveEdit(() => openTab('details', 'team'));
            }
      }
    />
  ) : null;

  const showAssemblingCard =
    stageStatus.kind === 'empty' &&
    !stageSource.html &&
    studioStatus &&
    studioStatus.status !== 'published' &&
    studioStatus.status !== 'abandoned' &&
    studioStatus.status !== 'needs_changes';

  const publishedVersion = shareIsLive ? activeGame.publishedVersion : undefined;
  const newest = versions[0]?.build.version;
  const hasVersions = tab === 'thread' && Boolean(studioStatus?.slug);
  const showVersions = hasVersions && !isCompact;

  const onReverted = (result: { version: string; token?: string }) => {
    if (selectedRef.current !== activeGame.token) return;
    setActivePreviewVersion(null);
    if (result.token) setHandoffToken(result.token);
    // Edits made while the request ran are asked about too.
    leaveEdit(() => openTab('thread'));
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
        covered={theaterOpen}
        editing={tab === 'edit' || tab === 'code'}
        stageHidden={tab === 'details'}
        coverUrl={coverOf(activeGame, 'large') ?? null}
        assembling={Boolean(showAssemblingCard)}
        playOverlay={tab === 'thread'}
        numberOf={(version) => versionNumber(studioStatus, version)}
        askToKeep={!activePreviewVersion && newest !== undefined && newest !== publishedVersion}
        onKeep={(version) => {
          const kept = version ?? newest ?? null;
          const before = accepted;
          setAccepted(kept);
          const number = versionNumber(studioStatus, kept);
          showStudioToast(t(number ? 'studioUi.review.keptNumber' : 'studioUi.review.kept', { number }), () =>
            setAccepted(before),
          );
        }}
        onReviewingChange={(next) => {
          setReviewing(next);
          // The question lives in the panel, so it opens.
          if (next) setStageMaximized(false);
        }}
        onNoteSent={() => showStudioToast(t('studioUi.review.sent'))}
        telemetryEnabled={!theaterOpen}
        onStatusChange={setStageStatus}
        onFixIt={(message) => {
          leaveEdit(() => {
            setChatDraft({ text: t('studioPanel.stage.fixItPrompt', { message }), seq: Date.now() });
            if (routeTab !== 'thread') openTab('thread');
          });
        }}
        onNewerStageWaiting={setNewerStageWaiting}
        onImproved={(newToken) => setHandoffToken(newToken)}
        editorPushRef={editorPushRef}
        onEditorControllerChange={setEditorController}
        deliveryInGate={Boolean(studioStatus?.gateProgress)}
        newerStageWaiting={newerStageWaiting}
        versionTools={
          tab === 'details' ? null : (
            <StudioVersionTools
              slug={hasVersions || activePreviewVersion ? studioStatus?.slug : undefined}
              versions={hasVersions ? versions : []}
              previewVersion={activePreviewVersion}
              onSelect={setActivePreviewVersion}
              onOpenAll={() => openTab('details', 'versions')}
              onReverted={onReverted}
              leaveEdit={leaveEdit}
              collapsed={stageMaximized && !isCompact && tab !== 'code'}
              expandLabel={t(tab === 'edit' ? 'studioUi.stage.settings' : 'studioUi.stage.panel')}
              onExpand={() => setStageMaximized(false)}
            />
          )
        }
        versionsSlot={
          showVersions && !stageMaximized ? (
            <StudioVersionStrip
              title={activeGame.title}
              status={studioStatus}
              versions={versions}
              publishedVersion={publishedVersion}
              accepted={accepted}
              previewVersion={activePreviewVersion}
              onSelect={setActivePreviewVersion}
              onOpenAll={() => openTab('details', 'versions')}
            />
          ) : null
        }
        checkVerdict={(version) => stageCheckVerdict(studioStatus, version)}
        onShownVersionChange={setShownStageVersion}
      />
      {showAssemblingCard ? <StudioStageCard status={studioStatus} /> : null}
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
      <StudioReviewSlotProvider>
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
          isCompact={isCompact}
          stageOrientation={stageSource.orientation}
          stageNode={stageNode}
          threadNode={threadNode}
          coverOf={coverOf}
          inviteInboxesNode={inviteInboxes}
          hasPendingInboxes={hasPendingInboxes}
          shareSlot={shareSlot}
          leaveEditRef={leaveEditRef}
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
          stageMaximized={stageMaximized}
          onStageMaximizedChange={setStageMaximized}
          isPlayPosture={posture === 'play'}
          playing={posture === 'play' && Boolean(stageSource.html) && !reviewing && !theaterOpen}
        />
      </StudioReviewSlotProvider>
    </StudioJournalCreatorProvider>
  );
}
