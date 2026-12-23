import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { studioPath } from '../../core/router.js';
import { fetchStudioGames, type StudioGame } from '../../studioApi.js';
import { collapseStudioGames, type StudioShelfGame } from '../../studioShelf.js';
import { defaultStudioToken } from './studioHomeMatters.js';

export function createStudioRemovalHandlers({
  activeGame,
  games,
  selectedRef,
  setSelected,
  setGames,
  applyShelfPage,
  setAbandonNotice,
  onNavigate,
}: {
  activeGame: StudioShelfGame;
  games: readonly StudioGame[];
  selectedRef: MutableRefObject<string | null>;
  setSelected: Dispatch<SetStateAction<string | null>>;
  setGames: Dispatch<SetStateAction<StudioGame[]>>;
  applyShelfPage: (page: Awaited<ReturnType<typeof fetchStudioGames>>, requested?: string) => void;
  setAbandonNotice: (title: string | null) => void;
  onNavigate: (path: string) => void;
}) {
  const onRemoved = async (token: string) => {
    const abandonedSlug = activeGame.slug;
    const abandonedTitle = activeGame.title;
    if (selectedRef.current === token) selectedRef.current = null;
    setSelected((current) => (current === token ? null : current));
    setGames((prev) => prev.filter((game) => game.token !== token));
    const fallbackToken = (list: readonly StudioGame[]) => defaultStudioToken(collapseStudioGames(list));
    try {
      const shelfPage = await fetchStudioGames(abandonedSlug ?? undefined);
      applyShelfPage(shelfPage, abandonedSlug ?? undefined);
      if (selectedRef.current !== null) return;
      const sibling =
        abandonedSlug && shelfPage.games.find((game) => game.slug === abandonedSlug && game.token !== token);
      onNavigate(sibling && abandonedSlug ? studioPath(abandonedSlug) : studioPath());
      if (sibling) {
        setSelected(sibling.token);
      } else {
        setAbandonNotice(abandonedTitle);
        setSelected(fallbackToken(shelfPage.games));
      }
    } catch {
      if (selectedRef.current !== null) return;
      onNavigate(studioPath());
      setAbandonNotice(abandonedTitle);
      setSelected(fallbackToken(games.filter((game) => game.token !== token)));
    }
  };

  const onLeftGame = () => {
    const token = activeGame.token;
    if (selectedRef.current === token) selectedRef.current = null;
    setSelected((current) => (current === token ? null : current));
    setGames((prev) => prev.filter((game) => game.token !== token));
    void fetchStudioGames()
      .then((shelfPage) => {
        applyShelfPage(shelfPage);
        onNavigate(studioPath());
      })
      .catch(() => {
        onNavigate(studioPath());
      });
  };

  const onDraftSharedChange = (shared: boolean) =>
    setGames((prev) => prev.map((game) => (game.token === activeGame.token ? { ...game, draftShared: shared } : game)));

  const onUnpublished = () =>
    setGames((prev) =>
      prev.map((game) =>
        game.slug === activeGame.slug ? { ...game, live: false, draftShared: false, livePublishedAt: undefined } : game,
      ),
    );

  return { onRemoved, onLeftGame, onDraftSharedChange, onUnpublished };
}
