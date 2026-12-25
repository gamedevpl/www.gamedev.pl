import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from '../../catalog.js';
import { usePendingReviews } from '../../pendingReviews.js';
import {
  isStudioGameShelfLive,
  matchesStudioShelfQuery,
  needsStudioAttention,
  studioShelfStatusKind,
  type StudioShelfGame,
} from '../../studioShelf.js';
import type { StudioShelfPaging } from './studioContainerTypes.js';
import { StudioCover } from './StudioCover.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import { StudioIcon } from './StudioIcon.js';
import { hasStudioHome, newestActivityFirst } from './studioHomeMatters.js';
import {
  isPinned,
  isSetAside,
  setAside,
  togglePinned,
  useStudioShelfPrefs,
  type StudioShelfPrefs,
} from './studioShelfPrefs.js';
import { showStudioToast } from './studioToastStore.js';
import './studio-home.css';
import './studio-library.css';
import './studio-tile.css';

const NO_RELEASES: readonly CatalogEntry[] = [];
const FILTERS = ['all', 'turn', 'working', 'live', 'draft', 'later'] as const;
export type StudioLibraryFilter = (typeof FILTERS)[number];

// The one word under a game; set-aside games ask for nothing.
function libraryState(
  game: StudioShelfGame,
  prefs: StudioShelfPrefs,
  pendingReviews: ReadonlyMap<string, number>,
  nowMs = Date.now(),
): Exclude<StudioLibraryFilter, 'all'> {
  const kind = studioShelfStatusKind(game, nowMs);
  if (kind === 'building' || kind === 'publishing') return 'working';
  if (isSetAside(prefs, game)) return 'later';
  if (needsStudioAttention(game, nowMs, pendingReviews)) return 'turn';
  return isStudioGameShelfLive(game) ? 'live' : 'draft';
}

function inFilter(
  filter: StudioLibraryFilter,
  game: StudioShelfGame,
  state: Exclude<StudioLibraryFilter, 'all'>,
): boolean {
  if (filter === 'all') return true;
  // A public game stays public while its next version waits.
  if (filter === 'live') return isStudioGameShelfLive(game);
  if (filter === 'draft') return !isStudioGameShelfLive(game);
  return state === filter;
}

export function StudioLibrary({
  games,
  releases = NO_RELEASES,
  totalGames,
  pages,
  coverOf,
  query,
  onQueryChange,
  onSelectGame,
  onBack,
  onNewGame,
}: {
  games: readonly StudioShelfGame[];
  // Playable demos built elsewhere; they open their page, not Studio.
  releases?: readonly CatalogEntry[];
  totalGames: number;
  pages: StudioShelfPaging;
  coverOf: StudioCoverOf;
  query: string;
  onQueryChange: (query: string) => void;
  onSelectGame: (token: string) => void;
  // Absent when there is no Start to go back to.
  onBack?: () => void;
  onNewGame: () => void;
}) {
  const { t } = useTranslation();
  const prefs = useStudioShelfPrefs();
  const pendingReviews = usePendingReviews();
  const [filter, setFilter] = useState<StudioLibraryFilter>('all');
  const rows = useMemo(
    () =>
      newestActivityFirst(games)
        .map((game) => ({ game, state: libraryState(game, prefs, pendingReviews) }))
        .sort((a, b) => Number(isPinned(prefs, b.game)) - Number(isPinned(prefs, a.game))),
    [games, prefs, pendingReviews],
  );
  const counts = useMemo(
    () => new Map(FILTERS.map((id) => [id, rows.filter((row) => inFilter(id, row.game, row.state)).length])),
    [rows],
  );
  const shown = rows.filter((row) => inFilter(filter, row.game, row.state) && matchesStudioShelfQuery(row.game, query));
  const extra = releases.filter((entry) => !games.some((game) => game.slug === entry.slug));
  const shownReleases = extra.filter(
    (entry) =>
      (filter === 'all' || filter === 'live') &&
      `${entry.title} ${entry.slug}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const countOf = (id: StudioLibraryFilter) =>
    (id === 'all' ? Math.max(totalGames, games.length) : (counts.get(id) ?? 0)) +
    (id === 'all' || id === 'live' ? extra.length : 0);
  const partial = games.length < totalGames;

  // Counts and search should cover every game, not one page.
  const { hasMore, pending, failed, loadMore } = pages;
  useEffect(() => {
    if (hasMore && !pending && !failed) loadMore();
  }, [hasMore, pending, failed, loadMore]);

  return (
    <div className="studio-library" data-testid="studio-library">
      <header className="studio-library-head">
        <div className="studio-library-title">
          {onBack ? (
            <button
              type="button"
              className="studio-icon-btn studio-library-back"
              aria-label={t('studioUi.back')}
              onClick={onBack}
            >
              <StudioIcon name="arrowLeft" size={22} />
            </button>
          ) : null}
          <h1>{t('studioPanel.shelf.heading')}</h1>
        </div>
        <label className="studio-library-search">
          <StudioIcon name="search" size={18} />
          <span className="studio-sr-only">{t('studioPanel.shelf.searchLabel')}</span>
          <input
            type="search"
            value={query}
            autoComplete="off"
            placeholder={t('studioUi.library.search')}
            onChange={(event) => onQueryChange(event.target.value)}
          />
        </label>
      </header>

      <div className="studio-library-filters" role="group" aria-label={t('studioPanel.shelf.filterAria')}>
        {FILTERS.filter((id) => id === 'all' || id === filter || countOf(id)).map((id) => (
          <button key={id} type="button" aria-pressed={filter === id} data-filter={id} onClick={() => setFilter(id)}>
            {t(`studioUi.library.filter.${id}`)} {countOf(id)}
            {partial && id !== 'all' ? '+' : ''}
          </button>
        ))}
      </div>

      {shown.length + shownReleases.length > 0 ? (
        <ul className="studio-library-grid">
          {shown.map(({ game, state }) => (
            <li key={game.token}>
              <button
                type="button"
                className="studio-tile"
                data-testid="studio-library-game"
                onClick={() => onSelectGame(game.token)}
              >
                <StudioCover title={game.title} src={coverOf(game, 'large')} />
                <strong title={game.title}>{game.title}</strong>
                <small className={state === 'turn' ? 'studio-your-turn' : undefined}>
                  {t(`studioUi.state.${state}`)}
                  {game.viewerRole === 'editor'
                    ? ` · ${t('studioPanel.shelf.editorRole', {
                        name: game.ownerProfileName ?? t('studioPanel.members.ownerUnknown'),
                      })}`
                    : ''}
                </small>
              </button>
              <TileMenu game={game} prefs={prefs} />
            </li>
          ))}
          {shownReleases.map((entry) => (
            <li key={entry.slug}>
              <a className="studio-tile" data-testid="studio-library-release" href={`/games/${entry.slug}`}>
                <StudioCover title={entry.title} src={releaseCover(entry)} />
                <strong title={entry.title}>{entry.title}</strong>
                <small>{t('studioUi.state.live')}</small>
              </a>
            </li>
          ))}
        </ul>
      ) : pending ? null : (
        <p className="studio-library-empty">{t('studioPanel.shelf.noMatches')}</p>
      )}

      {pending ? <p role="status">{t('studioPanel.shelf.loadingMore')}</p> : null}
      {failed ? (
        <p role="alert">
          {t('studioPanel.shelf.loadMoreError')}{' '}
          <button type="button" className="studio-cta" onClick={loadMore}>
            {t('studioPanel.shelf.loadMore')}
          </button>
        </p>
      ) : null}
      {hasStudioHome(games) ? null : (
        <button type="button" className="studio-cta is-big studio-home-new" onClick={onNewGame}>
          <StudioIcon name="plus" size={18} /> {t('studioPanel.shelf.newGame')}
        </button>
      )}
    </div>
  );
}

function releaseCover(entry: CatalogEntry): string | undefined {
  const shots = entry.media?.screenshots ?? [];
  const file = shots[defaultScreenshotIndex(shots)]?.file;
  return file ? catalogMediaUrl(entry.slug, file, 640) : undefined;
}

function TileMenu({ game, prefs }: { game: StudioShelfGame; prefs: StudioShelfPrefs }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pinned = isPinned(prefs, game);
  const aside = isSetAside(prefs, game);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const run = (text: string, action: () => void, undo: () => void) => {
    setOpen(false);
    action();
    showStudioToast(text, undo);
  };

  return (
    <div
      ref={ref}
      className="studio-library-menu"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="studio-icon-btn"
        aria-label={t('studioUi.library.more', { title: game.title })}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <StudioIcon name="dots" size={18} />
      </button>
      {open ? (
        <div>
          <button
            type="button"
            onClick={() =>
              run(
                t(pinned ? 'studioUi.library.unpinned' : 'studioUi.library.pinned', { title: game.title }),
                () => togglePinned(game),
                () => togglePinned(game),
              )
            }
          >
            {t(pinned ? 'studioUi.library.unpin' : 'studioUi.library.pin')}
          </button>
          <button
            type="button"
            onClick={() =>
              run(
                t(aside ? 'studioUi.later.back' : 'studioUi.later.done', { title: game.title }),
                () => setAside([game], !aside),
                () => setAside([game], aside),
              )
            }
          >
            {t(aside ? 'studioUi.later.bring' : 'studioUi.later.aside')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
