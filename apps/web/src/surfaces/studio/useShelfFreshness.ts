import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { gateOwesVerdict } from '../../buildLive.js';
import { fetchStudioGames, type StudioGame } from '../../studioApi.js';
import type { SubmissionStatus } from '../../submissionApi.js';

const REFRESH_MS = 60_000;

const FOLLOWED: ReadonlySet<SubmissionStatus['status']> = new Set([
  'queued',
  'building',
  'in_review',
  'publishing',
  'needs_changes',
]);

export function isStatusWorking(status: SubmissionStatus): boolean {
  if (status.status === 'publishing' || (gateOwesVerdict(status) && !status.canSeal)) return true;
  return (status.status === 'building' || status.status === 'queued') && !status.stall && !status.failure;
}

// The open game's row follows its live status.
export function withLiveStatus(games: StudioGame[], token: string, status: SubmissionStatus): StudioGame[] {
  const row = games.find((game) => game.token === token);
  if (!row || !FOLLOWED.has(status.status)) return games;
  const working = isStatusWorking(status) || undefined;
  const awaitsReply = status.stall === 'awaiting_input' || undefined;
  if (row.lastKnownStatus === status.status && row.working === working && row.awaitsReply === awaitsReply) return games;
  const next = { ...row, lastKnownStatus: status.status, working, awaitsReply };
  return games.map((game) => (game === row ? next : game));
}

// Newer rows replace old ones; the open game keeps its own.
export function mergeShelf(previous: StudioGame[], fresh: StudioGame[], openToken: string | null): StudioGame[] {
  const open = previous.find((game) => game.token === openToken);
  const isOpen = (game: StudioGame) =>
    Boolean(open && (game.token === open.token || (open.slug && game.slug === open.slug)));
  const incoming = fresh.filter((game) => !isOpen(game));
  const tokens = new Set(incoming.map((game) => game.token));
  const slugs = new Set(incoming.flatMap((game) => (game.slug ? [game.slug] : [])));
  const kept = previous.filter(
    (game) => isOpen(game) || !(tokens.has(game.token) || (game.slug && slugs.has(game.slug))),
  );
  return [...incoming, ...kept];
}

export function useShelfFreshness({
  games,
  setGames,
  openToken,
  status,
  ready,
}: {
  games: readonly StudioGame[];
  setGames: Dispatch<SetStateAction<StudioGame[]>>;
  openToken: string | null;
  status: SubmissionStatus | null;
  ready: boolean;
}) {
  useEffect(() => {
    if (openToken && status) setGames((previous) => withLiveStatus(previous, openToken, status));
  }, [openToken, status, games, setGames]);

  const openRef = useRef(openToken);
  useEffect(() => {
    openRef.current = openToken;
  }, [openToken]);

  // Asks again only while another game moves, or on return.
  const othersWork = games.some((game) => game.working && game.token !== openToken);
  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;
    let readAt = Date.now();
    const refresh = () => {
      if (document.hidden || Date.now() - readAt < REFRESH_MS) return;
      readAt = Date.now();
      fetchStudioGames()
        .then((page) => {
          if (!cancelled) setGames((previous) => mergeShelf(previous, page.games, openRef.current));
        })
        // The old list still works; the next turn asks again.
        .catch(() => undefined);
    };
    const timer = othersWork ? window.setInterval(refresh, REFRESH_MS) : undefined;
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [ready, othersWork, setGames]);
}
