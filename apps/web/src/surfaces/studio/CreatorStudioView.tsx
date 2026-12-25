import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../AuthContext.js';
import type { CatalogEntry } from '../../catalog.js';
import { studioPath, type StudioManageTab, type StudioTab } from '../../core/router.js';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { GameHealth } from '../../healthApi.js';
import { fetchStudioGames, fetchStudioHealth, fetchStudioScorecards, type StudioScorecard } from '../../studioApi.js';
import {
  collapseStudioGames,
  isStudioGamePublished,
  isStudioGameShelfLive,
  type StudioShelfGame,
} from '../../studioShelf.js';
import { useLoadPendingReviews } from '../../pendingReviews.js';
import { useStageSource } from '../../useStageSource.js';
import type { CodeActionsMode } from './CodeActionsMenu.js';
import { canShareStudioGame } from './studio-header-permissions.js';
import { StudioEditorInviteInbox } from './StudioEditorInviteInbox.js';
import { StudioSignedOutPanel } from './StudioSignedOutPanel.js';
import type { StagePosture, StageStatus } from './StudioStage.js';
import { StudioTransferInbox } from './StudioTransferInbox.js';
import { StudioContainer } from './StudioContainer.js';
import { healthFor } from './studioHealth.js';
import { isAgentPanelOpen, resolveManageTab } from './studioManageTabs.js';
import { resolveTab, studioAddress, tabAvailable } from './studioTabs.js';
import { useStudioCovers } from './useStudioCovers.js';
import { defaultStudioToken, STUDIO_LIBRARY } from './studioHomeMatters.js';
import { noteOpened } from './studioShelfPrefs.js';
import { useCompactStudio } from './useCompactStudio.js';
import { useHandoffClickGuard } from './useHandoffClickGuard.js';
import { useStudioPreviewSelection } from './useStudioPreviewSelection.js';
import { useStudioShelfLookup } from './useStudioShelfLookup.js';
import { useStudioShelfPages } from './useStudioShelfPages.js';
import { useStudioStatusPoll } from './useStudioStatusPoll.js';
import { useShelfFreshness } from './useShelfFreshness.js';
import './studio-connect.css';
import './studio-credentials.css';
import './studio-head-rail.css';
import './studio-panel.css';
import './studio-share.css';
import './studio-stage.css';
import './studio-stats.css';

type NavigateOptions = { replace?: boolean };

type CreatorStudioViewProps = {
  selectedGame?: string;
  selectedTab?: StudioTab;
  selectedManageTab?: StudioManageTab;
  selectedPosture?: 'play';
  catalogEntries?: readonly CatalogEntry[];
  onNavigate: (path: string, options?: NavigateOptions) => void;
  onPlay: (slug: string) => void;
  onRetryConcept?: (concept: string) => void;
};

export function CreatorStudioView({
  selectedGame: addressedGame,
  selectedTab,
  selectedManageTab,
  selectedPosture,
  catalogEntries,
  onNavigate,
  onPlay,
  onRetryConcept,
}: CreatorStudioViewProps) {
  useHandoffClickGuard();
  const { t } = useTranslation();
  const { user } = useAuth();
  useLoadPendingReviews(user?.uid);
  const libraryOpen = addressedGame === STUDIO_LIBRARY;
  const selectedGame = libraryOpen ? undefined : addressedGame;
  const [editorInviteCount, setEditorInviteCount] = useState(0);
  const [transferOfferCount, setTransferOfferCount] = useState(0);
  const hasPendingInboxes = editorInviteCount + transferOfferCount > 0;
  const [authOpen, setAuthOpen] = useState(false);
  const [shelfQuery, setShelfQuery] = useState('');
  const shelfPages = useStudioShelfPages(Boolean(shelfQuery.trim()), user?.uid);
  const { games, setGames, applyShelfPage, totalGames, shelfTruncated, shelfLoadedFor } = shelfPages;
  const [healthRows, setHealthRows] = useState<GameHealth[]>([]);
  const [scorecards, setScorecards] = useState<StudioScorecard[]>([]);
  const [healthDays, setHealthDays] = useState<string[] | null>([]);
  const [truncated, setTruncated] = useState(false);
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abandonNotice, setAbandonNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const [tab, setTab] = useState<StudioTab>(selectedTab ?? 'thread');
  const [manageTab, setManageTab] = useState<StudioManageTab>(selectedManageTab ?? 'overview');
  const editorPushRef = useRef<EditorContentPush | null>(null);
  const [editorController, setEditorController] = useState<EditorControllerState | null>(null);
  const isCompact = useCompactStudio();
  const coverOf = useStudioCovers(catalogEntries);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [handoffToken, setHandoffToken] = useState<string | null>(null);
  const shareContainerRef = useRef<HTMLDivElement>(null);

  const requestedGameRef = useRef(selectedGame);
  useEffect(() => {
    requestedGameRef.current = selectedGame;
  }, [selectedGame]);

  const shelfGames = useMemo(() => collapseStudioGames(games), [games]);

  const requestedShelfGame = useMemo(() => {
    if (!selectedGame) return null;
    const match = games.find((game) => game.slug === selectedGame || game.token === selectedGame);
    if (!match) return null;
    return (match.slug ? shelfGames.find((game) => game.slug === match.slug) : match) ?? null;
  }, [selectedGame, games, shelfGames]);
  const shelfLookup = useStudioShelfLookup({
    requestedGame: selectedGame,
    resolved: Boolean(requestedShelfGame),
    loadedFor: shelfLoadedFor,
    loading,
    failed: Boolean(error),
    truncated: shelfTruncated,
    onLoaded: applyShelfPage,
  });
  const shelfPending = loading || shelfLookup.pending;
  const shelfError = error ?? (shelfLookup.failed ? t('studioPanel.loadError') : null);

  useEffect(() => {
    if (requestedShelfGame) setSelected(requestedShelfGame.token);
    else if (!shelfPending)
      setSelected((current) => (selectedGame || libraryOpen ? null : defaultStudioToken(shelfGames, current)));
  }, [requestedShelfGame, selectedGame, libraryOpen, shelfPending, shelfGames]);

  useEffect(() => {
    if (!user) {
      setGames([]);
      setHealthRows([]);
      setScorecards([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const requested = requestedGameRef.current;
    Promise.all([fetchStudioGames(requested), fetchStudioHealth(days).catch(() => null)])
      .then(([shelfPage, health]) => {
        if (cancelled) return;
        const shelf = shelfPage.games;
        applyShelfPage(shelfPage, requested);
        setHealthRows(health?.games ?? []);
        setHealthDays(health?.days ?? null);
        setTruncated(health?.truncated ?? false);
        setLoading(false);
        const collapsed = collapseStudioGames(shelf);
        setSelected((current) => {
          if (current) {
            const stillOpen = collapsed.find((game) => game.token === current);
            if (stillOpen) return stillOpen.token;
            const raw = shelf.find((game) => game.token === current);
            if (raw?.slug) {
              const tip = collapsed.find((game) => game.slug === raw.slug);
              if (tip) return tip.token;
            }
          }
          const req = requestedGameRef.current;
          if (req) {
            const match = shelf.find((game) => game.slug === req || game.token === req);
            if (!match) return null;
            return (match.slug ? collapsed.find((game) => game.slug === match.slug)?.token : null) ?? match.token;
          }
          return defaultStudioToken(collapsed);
        });
      })
      .catch(() => {
        if (!cancelled) {
          setError(t('studioPanel.loadError'));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, days, t, applyShelfPage, setGames]);

  useEffect(() => {
    if (!user) {
      setScorecards([]);
      return;
    }
    let cancelled = false;
    fetchStudioScorecards()
      .then((cards) => {
        if (!cancelled) setScorecards(cards);
      })
      .catch(() => {
        if (!cancelled) setScorecards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    setHandoffToken(null);
  }, [selected]);

  const activeGame = useMemo(() => shelfGames.find((game) => game.token === selected) ?? null, [shelfGames, selected]);
  useEffect(() => {
    setEditorController(null);
  }, [activeGame?.token]);
  const threadToken = handoffToken ?? activeGame?.token ?? null;
  const playtestGame = useMemo((): StudioShelfGame | null => {
    if (!activeGame) return null;
    if (!handoffToken || handoffToken === activeGame.token) return activeGame;
    return {
      ...activeGame,
      token: handoffToken,
      lastKnownStatus: 'building',
      publishedAt: undefined,
      livePublishedAt: undefined,
    };
  }, [activeGame, handoffToken]);
  const playtestPublished = Boolean(playtestGame && isStudioGamePublished(playtestGame) && !handoffToken);

  const stageToken = playtestGame?.token ?? null;
  const [posture, setPosture] = useState<StagePosture>('watch');
  const playRequestedRef = useRef(selectedPosture === 'play');
  const studioStatus = useStudioStatusPoll(stageToken);
  useShelfFreshness({ games, setGames, openToken: selected, status: studioStatus, ready: Boolean(user) && !loading });
  const [activePreviewVersion, setActivePreviewVersion] = useStudioPreviewSelection(stageToken, studioStatus);
  const stageSource = useStageSource(stageToken ?? '', studioStatus, { selectedPreviewVersion: activePreviewVersion });
  const [stageStatus, setStageStatus] = useState<StageStatus>({ kind: 'empty' });
  const [chatDraft, setChatDraft] = useState<{ text: string; seq: number } | null>(null);
  const [newerStageWaiting, setNewerStageWaiting] = useState(false);
  const [shownStageVersion, setShownStageVersion] = useState<string | null>(null);
  const playingVersion = stageSource.html ? shownStageVersion : null;

  useEffect(() => {
    if (!stageToken) return;
    setPosture(playRequestedRef.current ? 'play' : 'watch');
    playRequestedRef.current = false;
    setStageStatus({ kind: 'empty' });
    setNewerStageWaiting(false);
    setChatDraft(null);
  }, [stageToken]);

  // A "play" link can also arrive while the studio is open.
  useEffect(() => {
    if (selectedPosture !== 'play') return;
    if (stageToken && stageToken === requestedShelfGame?.token) setPosture('play');
    else playRequestedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPosture]);

  useEffect(() => {
    if (activeGame) noteOpened(activeGame);
  }, [activeGame]);

  const selectedHealth = activeGame ? healthFor(activeGame, healthRows) : null;
  const selectedScorecard = activeGame?.slug
    ? (scorecards.find((card) => card.slug === activeGame.slug) ?? null)
    : null;
  const shelfSummaryCount = shelfTruncated ? totalGames : shelfGames.length;
  const missingGame = Boolean(selectedGame) && !shelfPending && !shelfError && shelfGames.length > 0 && !activeGame;
  useEffect(() => {
    if (!selected) return;
    if (selectedGame && selected !== requestedShelfGame?.token) return;
    const game = shelfGames.find((entry) => entry.token === selected);
    if (!game) return;
    const next = resolveTab(game, selectedTab);
    const nextManage: StudioManageTab = next === 'details' ? (selectedManageTab ?? 'overview') : 'overview';
    setTab(next);
    if (next === 'details') setManageTab(nextManage);
    if (!selectedGame) return;
    const canonical = studioPath(studioAddress(game), next, next === 'details' ? nextManage : undefined);
    if (window.location.pathname !== canonical) {
      onNavigate(canonical, { replace: true });
    }
  }, [selected, selectedTab, selectedManageTab, selectedGame, requestedShelfGame, shelfGames, onNavigate]);

  function selectGame(token: string) {
    const next = shelfGames.find((game) => game.token === token) ?? null;
    setSelected(token);
    if (!next) return;
    // Switching games keeps the place, so one check spans many games.
    const nextTab = resolveTab(next, isAgentPanelOpen(tab, manageTab) ? 'thread' : tab);
    const nextManage = nextTab === 'details' ? resolveManageTab(next, manageTab) : undefined;
    setTab(nextTab);
    if (nextManage) setManageTab(nextManage);
    onNavigate(studioPath(studioAddress(next), nextTab, nextManage));
  }

  const openTabRef = useRef((next: StudioTab, nextManage?: StudioManageTab) => {
    void next;
    void nextManage;
  });

  function openTab(next: StudioTab, nextManage?: StudioManageTab, options?: NavigateOptions) {
    if (!activeGame || !tabAvailable(activeGame, next)) return;
    setShareMenuOpen(false);
    setTab(next);
    // Manage never reopens on the panel that moved to Build.
    const lastManage = manageTab === 'cli' ? 'overview' : manageTab;
    const resolvedManage = next === 'details' ? (nextManage ?? lastManage) : undefined;
    if (resolvedManage) setManageTab(resolvedManage);
    if ((next === 'edit' || next === 'code' || next === 'details') && posture === 'play') {
      setPosture('watch');
    }
    const path = studioPath(studioAddress(activeGame), next, resolvedManage);
    if (options) onNavigate(path, options);
    else onNavigate(path);
  }
  openTabRef.current = openTab;

  function handleManageTabChange(nextManage: StudioManageTab) {
    setManageTab(nextManage);
    if (activeGame && tab === 'details') {
      onNavigate(studioPath(studioAddress(activeGame), 'details', nextManage));
    }
  }

  const [pendingCodeActions, setPendingCodeActions] = useState<{ mode: CodeActionsMode; nonce: number } | null>(null);
  const codeShortcutStateRef = useRef({ tab, manageTab, activeGame, posture });
  codeShortcutStateRef.current = { tab, manageTab, activeGame, posture };
  const forcedCodeReturnRef = useRef<{ tab: StudioTab; manageTab: StudioManageTab; posture: StagePosture } | null>(
    null,
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const isQuickOpen = key === 'p';
      const isSearch = key === 'f' && event.shiftKey;
      if (!isQuickOpen && !isSearch) return;
      const { activeGame: currentGame, ...from } = codeShortcutStateRef.current;
      if (from.tab === 'code' || !currentGame || !tabAvailable(currentGame, 'code')) return;
      event.preventDefault();
      forcedCodeReturnRef.current = from;
      setPendingCodeActions((current) => ({
        mode: isQuickOpen ? (event.shiftKey ? 'commands' : 'files') : 'search',
        nonce: (current?.nonce ?? 0) + 1,
      }));
      openTabRef.current('code');
    }
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  function handleCodeActionsMenuCancelled() {
    const restore = forcedCodeReturnRef.current;
    forcedCodeReturnRef.current = null;
    if (!restore) return;
    openTab(restore.tab, restore.manageTab, { replace: true });
    setPosture(restore.posture);
  }

  const canShare = canShareStudioGame(activeGame);
  const shareIsLive = Boolean(activeGame && isStudioGameShelfLive(activeGame));
  const shareTitle = t(shareIsLive ? 'studioPanel.share.liveTitle' : 'studioPanel.share.title');

  useEffect(() => {
    setShareMenuOpen(false);
  }, [selected]);

  useEffect(() => {
    if (!shareMenuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShareMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (shareContainerRef.current?.contains(event.target as Node)) return;
      setShareMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [shareMenuOpen]);

  if (!user) return <StudioSignedOutPanel authOpen={authOpen} setAuthOpen={setAuthOpen} onNavigate={onNavigate} />;

  const onInviteAccepted = async (slug: string) => {
    try {
      const shelfPage = await fetchStudioGames(slug);
      applyShelfPage(shelfPage, slug, selectedRef.current);
    } catch {
      // The shelf catches up on reload.
    }
  };

  const inboxVisible = !activeGame || shelfGames.length >= 2 || hasPendingInboxes;

  const inviteInboxes = (
    <>
      <StudioEditorInviteInbox
        visible={inboxVisible}
        onPendingCountChange={setEditorInviteCount}
        onAccepted={(slug) => void onInviteAccepted(slug)}
      />
      <StudioTransferInbox
        visible={inboxVisible}
        onPendingCountChange={setTransferOfferCount}
        onAccepted={(slug) => void onInviteAccepted(slug)}
      />
    </>
  );

  return (
    <StudioContainer
      props={{
        activeGame,
        shelfPending,
        shelfError,
        missingGame,
        requestedGame: selectedGame,
        shelfPages,
        games,
        shelfGames,
        studioStatus,
        userHandle: user.handle,
        selected,
        selectedRef,
        setSelected,
        setGames,
        applyShelfPage,
        abandonNotice,
        setAbandonNotice,
        tab,
        manageTab,
        onManageTabChange: handleManageTabChange,
        openTab: (next, pane) => openTab(next, pane),
        selectGame,
        onNavigate,
        onPlay,
        onRetryConcept,
        isCompact,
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
        shelfQuery,
        setShelfQuery,
        shelfSummaryCount,
        coverOf,
        catalogEntries,
        libraryOpen,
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
      }}
    />
  );
}
