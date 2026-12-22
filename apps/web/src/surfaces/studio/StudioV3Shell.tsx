import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogOrientation, StudioMode } from '@gamedevpl/contract';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import { GameTheater } from '../../GameTheater.js';
import type { GameHealth } from '../../healthApi.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { sealPreview, type SubmissionStatus } from '../../submissionApi.js';
import { recordStudioModeOpened, recordStudioPublishCtaClicked } from '../../visitTelemetry.js';
import type { StudioTab } from '../../core/router.js';
import type { CodeActionsMode } from './CodeActionsMenu.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { pokeStudioStatus } from './studioStatusStore.js';
import { StudioSubmitConfirmDialog } from './StudioSubmitConfirmDialog.js';
import { StudioV3BuildBanner } from './StudioV3BuildBanner.js';
import { StudioV3EditPane } from './StudioV3EditPane.js';
import { StudioV3Header } from './StudioV3Header.js';
import { StudioV3MobileDrawer } from './StudioV3MobileDrawer.js';
import { StudioV3SaveGuardDialog, type SaveGuardState } from './StudioV3SaveGuardDialog.js';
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
}: {
  game: StudioShelfGame;
  shelfGames: readonly StudioShelfGame[];
  studioStatus: SubmissionStatus | null;
  userHandle?: string | null;
  tab: StudioTab;
  openTab: (next: StudioTab) => void;
  onSelectGame: (token: string) => void;
  onNavigate: (path: string) => void;
  onPlay: (slug: string) => void;
  isCompact: boolean;
  stageHasHtml: boolean;
  stageRawHtml: string | null;
  stageOrientation?: CatalogOrientation;
  stageNode: ReactNode;
  threadNode: ReactNode;
  renderShelfSidebar: (onSelect: (token: string) => void, onNewGame: () => void) => ReactNode;
  inviteInboxesNode: ReactNode;
  hasPendingInboxes: boolean;
  shareSlot: ReactNode;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
  onOpenPlaytest: () => void;
  onSelectPreviewVersion: (version: string | null) => void;
  activePreviewVersion: string | null;
  playingVersion: string | null;
  onReverted: (result: { version: string; token?: string; roundOpened?: number }) => void;
  onSwitchToPlatform: () => Promise<void>;
  onDraftSharedChange: (shared: boolean) => void;
  onUnpublished: () => void;
  onRemoved: (token: string) => void | Promise<void>;
  onLeftGame: () => void;
  editorPushRef: MutableRefObject<EditorContentPush | null>;
  editorController: EditorControllerState | null;
  pendingCodeActions: { mode: CodeActionsMode; nonce: number } | null;
  onPendingCodeActionsConsumed: () => void;
  onPreviewReady: (html: string) => void;
  onActionsMenuCancelled: () => void;
  onPrefillChat: (text: string) => void;
  mediaToken: string;
}) {
  const { t, i18n } = useTranslation();
  const mode = modeForStudioTab(tab);
  const [editSubTab, setEditSubTab] = useState<StudioEditSubTab>(tab === 'code' ? 'code' : 'params');
  const [manageTab, setManageTab] = useState<StudioManageTab>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [theaterOpen, setTheaterOpen] = useState(false);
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
    [game.token, guardAndRun, onSelectGame],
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

      {!showProjectRail && hasPendingInboxes ? (
        <div className="studio-v3-pinned-inboxes" data-testid="studio-v3-pinned-inboxes">
          {inviteInboxesNode}
        </div>
      ) : null}

      <div className="studio-v3-workspace">
        {showProjectRail ? (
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
        inviteInboxes={inviteInboxesNode}
      />

      <StudioSubmitConfirmDialog
        isOpen={submitConfirmOpen}
        target={snapshot.submitTarget}
        tag={snapshot.draftTag}
        busy={submitBusy}
        error={submitError}
        onConfirm={() => void handleConfirmSubmit()}
        onClose={() => setSubmitConfirmOpen(false)}
      />

      <StudioV3SaveGuardDialog
        state={saveGuard}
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
      />

      {theaterOpen && (publicPlaySlug || stageRawHtml) ? (
        <GameTheater
          title={game.title}
          badge={
            publicPlaySlug
              ? { icon: 'gamepad', label: t('catalog.playingBadge', { defaultValue: 'Playing' }) }
              : { icon: 'wrench', label: t('statusView.draftBadge') }
          }
          source={publicPlaySlug ? { slug: publicPlaySlug } : { html: stageRawHtml! }}
          orientation={stageOrientation}
          onExit={() => setTheaterOpen(false)}
        />
      ) : null}
    </div>
  );
}
