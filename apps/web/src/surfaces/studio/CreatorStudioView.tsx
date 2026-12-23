import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../AuthContext.js';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from '../../catalog.js';
import { studioPath, type StudioManageTab, type StudioTab } from '../../core/router.js';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { GameHealth } from '../../healthApi.js';
import { fetchStudioGames, fetchStudioHealth, fetchStudioScorecards, type StudioScorecard } from '../../studioApi.js';
import {
  collapseStudioGames,
  filterStudioGames,
  isStudioGamePublished,
  isStudioGameShelfLive,
  needsStudioAttention,
  type StudioShelfFilter,
  type StudioShelfGame,
} from '../../studioShelf.js';
import { buildMediaUrl } from '../../submissionApi.js';
import { useLoadPendingReviews, usePendingReviews } from '../../pendingReviews.js';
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
import { defaultStudioToken, hasStudioHome } from './studioHomeMatters.js';
import { useHandoffClickGuard } from './useHandoffClickGuard.js';
import { useStudioPreviewSelection } from './useStudioPreviewSelection.js';
import { useStudioShelfLookup } from './useStudioShelfLookup.js';
import { useStudioShelfPages } from './useStudioShelfPages.js';
import { useStudioStatusPoll } from './useStudioStatusPoll.js';
import './studio-connect.css';
import './studio-credentials.css';
import './studio-head-rail.css';
import './studio-panel.css';
import './studio-share.css';
import './studio-shelf.css';
import './studio-stage.css';
import './studio-stats.css';

const SHELF_DRAWER_MAX_WIDTH = 800;
const SHELF_DRAWER_MAX_HEIGHT = 500;
const SHELF_DRAWER_QUERY = `(max-width: ${SHELF_DRAWER_MAX_WIDTH}px), (max-height: ${SHELF_DRAWER_MAX_HEIGHT}px)`;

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
  selectedGame,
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
  const pendingReviews = usePendingReviews();
  const [editorInviteCount, setEditorInviteCount] = useState(0);
  const [transferOfferCount, setTransferOfferCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const hasPendingInboxes = editorInviteCount + transferOfferCount > 0;
  const [authOpen, setAuthOpen] = useState(false);
  const [shelfQuery, setShelfQuery] = useState('');
  const [shelfFilter, setShelfFilter] = useState<StudioShelfFilter>('all');
  const shelfPages = useStudioShelfPages(Boolean(shelfQuery.trim()) || shelfFilter !== 'all', user?.uid);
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
  const [thumbByToken, setThumbByToken] = useState<Map<string, string>>(() => new Map());
  const editorPushRef = useRef<EditorContentPush | null>(null);
  const [editorController, setEditorController] = useState<EditorControllerState | null>(null);
  const [shelfIsDrawer, setShelfIsDrawer] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [handoffToken, setHandoffToken] = useState<string | null>(null);
  const shelfSearchId = useId();
  const shelfSearchRef = useRef<HTMLInputElement>(null!);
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
    else if (!shelfPending) setSelected((current) => (selectedGame ? null : defaultStudioToken(shelfGames, current)));
  }, [requestedShelfGame, selectedGame, shelfPending, shelfGames]);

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
  const initialSelectedPostureRef = useRef(selectedPosture);
  const firstStageTokenAppliedRef = useRef(false);
  const studioStatus = useStudioStatusPoll(stageToken);
  useEffect(() => {
    const firstShot = studioStatus?.media?.[0];
    if (!activeGame || !firstShot) return;
    const url = buildMediaUrl(threadToken ?? activeGame.token, firstShot);
    setThumbByToken((prev) => {
      if (prev.get(activeGame.token) === url) return prev;
      const next = new Map(prev);
      next.set(activeGame.token, url);
      return next;
    });
  }, [activeGame, threadToken, studioStatus?.media]);

  const posterBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of catalogEntries ?? []) {
      const shots = entry.media?.screenshots ?? [];
      if (shots.length === 0) continue;
      const shot = shots[defaultScreenshotIndex(shots)];
      if (shot?.file) map.set(entry.slug, catalogMediaUrl(entry.slug, shot.file, 160));
    }
    return map;
  }, [catalogEntries]);
  const [activePreviewVersion, setActivePreviewVersion] = useStudioPreviewSelection(stageToken, studioStatus);
  const stageSource = useStageSource(stageToken ?? '', studioStatus, { selectedPreviewVersion: activePreviewVersion });
  const [stageStatus, setStageStatus] = useState<StageStatus>({ kind: 'empty' });
  const [chatDraft, setChatDraft] = useState<{ text: string; seq: number } | null>(null);
  const [newerStageWaiting, setNewerStageWaiting] = useState(false);
  const [shownStageVersion, setShownStageVersion] = useState<string | null>(null);
  const playingVersion = stageSource.html ? shownStageVersion : null;

  useEffect(() => {
    if (!stageToken) return;
    const deepLinkPlay = !firstStageTokenAppliedRef.current && initialSelectedPostureRef.current === 'play';
    firstStageTokenAppliedRef.current = true;
    setPosture(deepLinkPlay ? 'play' : 'watch');
    setStageStatus({ kind: 'empty' });
    setNewerStageWaiting(false);
    setChatDraft(null);
  }, [stageToken]);

  const selectedHealth = activeGame ? healthFor(activeGame, healthRows) : null;
  const selectedScorecard = activeGame?.slug
    ? (scorecards.find((card) => card.slug === activeGame.slug) ?? null)
    : null;
  const visibleGames = useMemo(
    () => filterStudioGames(shelfGames, { filter: shelfFilter, query: shelfQuery, pendingReviews }),
    [shelfGames, shelfFilter, shelfQuery, pendingReviews],
  );
  const shelfSummaryCount = shelfTruncated ? totalGames : shelfGames.length;
  const missingGame = Boolean(selectedGame) && !shelfPending && !shelfError && shelfGames.length > 0 && !activeGame;
  const attentionCount = useMemo(
    () => shelfGames.filter((game) => needsStudioAttention(game, Date.now(), pendingReviews)).length,
    [shelfGames, pendingReviews],
  );
  const liveCount = useMemo(() => shelfGames.filter((game) => isStudioGameShelfLive(game)).length, [shelfGames]);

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

  useEffect(() => {
    const query = typeof window.matchMedia === 'function' ? window.matchMedia(SHELF_DRAWER_QUERY) : null;
    const sync = () =>
      setShelfIsDrawer(
        query
          ? query.matches
          : window.innerWidth <= SHELF_DRAWER_MAX_WIDTH || window.innerHeight <= SHELF_DRAWER_MAX_HEIGHT,
      );
    sync();
    query?.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      query?.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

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

  const inboxVisible =
    shelfGames.length === 0 ||
    (!activeGame && hasStudioHome(shelfGames)) ||
    (shelfIsDrawer ? drawerOpen : !activeGame || shelfGames.length >= 2 || hasPendingInboxes);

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

  const shelfListEmptyLabel = shelfPages.pending || shelfPages.failed ? '' : t('studioPanel.shelf.noMatches');

  return (
    <StudioContainer
      props={{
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
        userHandle: user.handle,
        selected,
        selectedRef,
        setSelected,
        setGames,
        applyShelfPage,
        abandonNotice,
        setAbandonNotice,
        drawerOpen,
        setDrawerOpen,
        tab,
        manageTab,
        onManageTabChange: handleManageTabChange,
        openTab: (next, pane) => openTab(next, pane),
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
      }}
    />
  );
}
