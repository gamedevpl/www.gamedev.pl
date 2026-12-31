import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { gamePageHandle, type CatalogEntry } from './catalog.js';
import type { User } from './AuthContext.js';
import { gamePath, playPath, type AppRoute } from './core/router.js';
import { parseOAuthReturnParam } from './oauthRedirect.js';
import { takeSplashPlay } from './splashPlayResume.js';
import { createPartySession, type PartySession } from './surfaces/party/mpApi.js';
import { isPlayVia, recordVisitEvent, type PlayVia } from './visitTelemetry.js';
import type { CatalogStatus } from './useCatalogData.js';
import type { Navigate } from './useAppNavigation.js';

export type StageContent =
  | {
      type: 'catalog';
      game: CatalogEntry;
      // Which home page surface launched this play, if it did.
      via?: PlayVia;
    }
  | { type: 'party'; game: CatalogEntry; session: PartySession; via?: PlayVia };

function directPlay(game: CatalogEntry): StageContent {
  const via = new URLSearchParams(window.location.search).get('via');
  return { type: 'catalog', game, ...(isPlayVia(via) ? { via } : {}) };
}

export type UseGameTheaterOptions = {
  route: AppRoute;
  catalogEntries: CatalogEntry[];
  catalogStatus: CatalogStatus;
  user: User | null;
  navigate: Navigate;
  exitOverlay?: (fallbackPath?: string) => void;
  setIsAuthModalOpen: Dispatch<SetStateAction<boolean>>;
  setRecommendationsRefreshKey: Dispatch<SetStateAction<number>>;
};

export type UseGameTheaterResult = {
  stageContent: StageContent | null;
  partyError: string | null;
  handlePlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  handleExitCatalogTheater: () => void;
  handleExitPartyTheater: () => void;
  handlePlayTogether: (game: CatalogEntry, via?: PlayVia) => Promise<void>;
};

// What is on stage, how it got there, and how it leaves.
export function useGameTheater({
  route,
  catalogEntries,
  catalogStatus,
  user,
  navigate,
  exitOverlay,
  setIsAuthModalOpen,
  setRecommendationsRefreshKey,
}: UseGameTheaterOptions): UseGameTheaterResult {
  const { t } = useTranslation();
  const [stageContent, setStageContent] = useState<StageContent | null>(null);
  const [partyError, setPartyError] = useState<string | null>(null);

  // The fixed overlay is the only scrollable surface while a game runs.
  useEffect(() => {
    if (!stageContent) return;
    document.body.classList.add('player-open');
    return () => document.body.classList.remove('player-open');
  }, [stageContent]);

  // Reopen the splash game that asked for sign-in.
  useEffect(() => {
    if (!user) return;
    const slug = takeSplashPlay();
    // A pending OAuth return owns this sign-in.
    if (slug && !parseOAuthReturnParam(window.location.search)) navigate(playPath(slug));
  }, [user, navigate]);

  // `/play/<slug>` auto-opens theater once the catalog confirms the game.
  useEffect(() => {
    if (stageContent?.type === 'catalog') {
      if (route.view !== 'play' && route.view !== 'game' && route.view !== 'creator') {
        setStageContent(null);
        return;
      }
      if (route.view === 'play' && stageContent.game.slug !== route.slug) {
        const nextEntry = catalogEntries.find((game) => game.slug === route.slug);
        if (catalogStatus === 'ready' && !nextEntry) {
          setStageContent(null);
        } else if (nextEntry) {
          setStageContent(directPlay(nextEntry));
        }
        return;
      }
      if (route.view === 'game' && stageContent.game.slug !== route.slug) {
        setStageContent(null);
        return;
      }
      const entry = catalogEntries.find((game) => game.slug === stageContent.game.slug);
      if (entry && stageContent.game !== entry) {
        setStageContent((prev) =>
          prev?.type === 'catalog' && prev.game.slug === entry.slug ? { ...prev, game: entry } : prev,
        );
      }
      // Unlisted games never sit in the catalog; their page opened them.
      if (catalogStatus === 'ready' && !entry && stageContent.game.listed !== false) {
        setStageContent(null);
      }
      return;
    }

    if (route.view !== 'play' || window.parent !== window) return;
    const entry = catalogEntries.find((game) => game.slug === route.slug);
    // Wait so unknown slugs do not flash a 404 theater.
    if (catalogStatus !== 'ready' || !entry) return;

    setStageContent(directPlay(entry));
  }, [route, catalogEntries, catalogStatus, stageContent]);

  // A sandboxed game's progress is lost to a stray Cmd-R.
  useEffect(() => {
    if (!stageContent) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [stageContent]);

  function handlePlayGame(game: CatalogEntry, via?: PlayVia) {
    recordVisitEvent({ type: 'play_requested', ...(via ? { via } : {}) });
    const fullEntry = catalogEntries.find((e) => e.slug === game.slug) ?? game;
    setStageContent({ type: 'catalog', game: fullEntry, ...(via === undefined ? {} : { via }) });
    // A game page hosts only its own game.
    const hostedHere = route.view === 'creator' || (route.view === 'game' && route.slug === game.slug);
    if (!hostedHere) {
      navigate(playPath(game.slug));
    }
    // Soft refresh so "continue" / genre picks update after the next home visit.
    setRecommendationsRefreshKey((n) => n + 1);
  }

  function handleExitCatalogTheater() {
    if (route.view === 'play' && stageContent?.type === 'catalog') {
      const game = stageContent.game;
      const canonical = gamePath(gamePageHandle(game), game.slug);
      if (exitOverlay) {
        exitOverlay(canonical);
      } else {
        navigate(canonical, { replace: true });
      }
      setStageContent(null);
      return;
    }
    setStageContent(null);
  }

  function handleExitPartyTheater() {
    if (route.view === 'play' && stageContent?.type === 'party') {
      const game = stageContent.game;
      const canonical = gamePath(gamePageHandle(game), game.slug);
      if (exitOverlay) {
        exitOverlay(canonical);
      } else {
        navigate(canonical, { replace: true });
      }
      setStageContent(null);
      return;
    }
    setStageContent(null);
  }

  async function handlePlayTogether(game: CatalogEntry, via?: PlayVia) {
    if (!user) {
      setIsAuthModalOpen(true);
      return;
    }
    if (!game.multiplayer) return;

    setPartyError(null);
    try {
      const session = await createPartySession(game.slug, game.multiplayer.maxPlayers);
      setStageContent({ type: 'party', game, session, ...(via === undefined ? {} : { via }) });
      document.getElementById('stage')?.scrollIntoView?.({ behavior: 'smooth' });
    } catch (error) {
      setPartyError(error instanceof Error ? error.message : t('errors.generic'));
    }
  }

  return {
    stageContent,
    partyError,
    handlePlayGame,
    handleExitCatalogTheater,
    handleExitPartyTheater,
    handlePlayTogether,
  };
}
