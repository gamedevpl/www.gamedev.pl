import { useCallback, useEffect, useState } from 'react';
import { fetchStudioGames, type StudioGame, type StudioGamesResponse } from '../../studioApi.js';

export function useStudioShelfPages(searching: boolean, uid?: string) {
  const [games, setGames] = useState<StudioGame[]>([]);
  const [page, setPage] = useState<{ owner?: string; cursor?: string | null; truncated: boolean; total: number }>({
    truncated: false,
    total: 0,
  });
  const [shelfLoadedFor, setShelfLoadedFor] = useState<string>();
  const [requested, setRequested] = useState(false);
  const [failed, setFailed] = useState(false);
  const applyShelfPage = useCallback(
    (result: StudioGamesResponse, game?: string, keepToken?: string | null) => {
      setGames((previous) => {
        const kept = keepToken && previous.find((item) => item.token === keepToken);
        return kept && !result.games.some((item) => item.token === keepToken) ? [...result.games, kept] : result.games;
      });
      setPage({ owner: uid, cursor: result.nextCursor, total: result.totalGames, truncated: result.truncated });
      setShelfLoadedFor(game);
      setRequested(false);
      setFailed(false);
    },
    [uid],
  );

  const pending = Boolean(uid && uid === page.owner && page.cursor && (requested || searching) && !failed);
  useEffect(() => {
    if (!pending || !page.cursor) return;
    let cancelled = false;
    void fetchStudioGames(undefined, page.cursor)
      .then((result) => {
        if (cancelled) return;
        setGames((previous) => {
          const known = new Set(previous.map((game) => game.token));
          return [...previous, ...result.games.filter((game) => !known.has(game.token))];
        });
        setPage({
          owner: uid,
          cursor: result.nextCursor,
          total: result.totalGames,
          truncated: Boolean(result.nextCursor),
        });
        setRequested(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setRequested(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page, pending, uid]);
  const loadMore = () => {
    setFailed(false);
    setRequested(true);
  };
  return {
    games,
    setGames,
    applyShelfPage,
    shelfLoadedFor,
    totalGames: page.total,
    shelfTruncated: page.truncated,
    hasMore: Boolean(page.cursor),
    pending,
    failed,
    loadMore,
  };
}
