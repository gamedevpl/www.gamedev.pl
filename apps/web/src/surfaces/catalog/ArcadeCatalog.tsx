import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import './catalog-toolbar.css';
import './catalog.css';
import { useAuth } from '../../AuthContext.js';
import { type CatalogEntry } from '../../catalog.js';
import { releasesOf } from '../../releases.js';
import { CatalogCard } from './CatalogCard.js';
import { buildCatalogPageTokens } from './catalogPagination.js';
import { catalogSortNeedsSignals } from './catalogSort.js';
import { ArcadeCategoryShelves } from './ArcadeCategoryShelves.js';
import { ArcadeCuratedRails } from './ArcadeCuratedRails.js';
import { ArcadeToolbar } from './ArcadeToolbar.js';
import { MascotMoment } from '../../Mascot.js';
import { PixelIcon } from '../../PixelIcon.js';
import { watchCatalogScrollIdle } from './catalogScrollIdle.js';
import { useCatalogBrowsing } from './useCatalogBrowsing.js';
import { useCatalogOrdering } from './useCatalogOrdering.js';
import { useCatalogSortAndFilters } from './useCatalogSortAndFilters.js';
import { useCatalogSortSignals } from './useCatalogSortSignals.js';
import { useCreatorShelf } from './useCreatorShelf.js';
import { useCuratedCatalogLists } from './useCuratedCatalogLists.js';
import { useFeaturedPool } from './useFeaturedPool.js';
import type { PlayVia } from '../../visitTelemetry.js';

type ArcadeCatalogProps = {
  catalogStatus: 'loading' | 'ready' | 'error';
  catalogError: string | null;
  catalogEntries: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
  onRetryCatalog: () => void;
  /** Bump after a play so the grid can re-sort from fresh affinity. */
  recommendationsRefreshKey?: number;
  /** Bump after a new submission so Yours pins refresh. */
  creatorGamesRefreshKey?: number;
  // Builds in flight; a change re-reads the shelf.
  activeBuildCount?: number;
  lastExitedGame?: CatalogEntry | null;
  onDismissPostPlay?: () => void;
  onNavigate?: (path: string) => void;
};

export function ArcadeCatalog({
  catalogStatus,
  catalogError,
  catalogEntries,
  onPlayGame,
  onPlayTogether,
  onRetryCatalog,
  recommendationsRefreshKey = 0,
  creatorGamesRefreshKey = 0,
  activeBuildCount = 0,
  lastExitedGame = null,
  onDismissPostPlay,
  onNavigate,
}: ArcadeCatalogProps) {
  const { t, i18n } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const viewerUid = user?.uid ?? null;
  const locale = i18n.language;
  const { sortMode, filters, sortMenuOpen, sortMenuRef, toggleSortMenu, handleSortChange, toggleFilter, clearFilters } =
    useCatalogSortAndFilters();
  const { signals, signalsReady } = useCatalogSortSignals(viewerUid, recommendationsRefreshKey);
  const { mySlugs: builtSlugs, creatorGamesReady } = useCreatorShelf({
    authLoading,
    viewerUid,
    locale,
    creatorGamesRefreshKey,
    activeBuildCount,
  });
  const mySlugs = useMemo(
    () => new Set([...builtSlugs, ...releasesOf(catalogEntries, user?.handle).map((entry) => entry.slug)]),
    [builtSlugs, catalogEntries, user?.handle],
  );
  const { featuredPool, featuredPoolReady } = useFeaturedPool();

  useEffect(() => watchCatalogScrollIdle(), []);

  const hasCatalog = catalogStatus === 'ready' && catalogEntries.length > 0;
  // Your-games filtering needs a signed-in creator with published games.
  const canFilterYourGames = Boolean(user) && mySlugs.size > 0;
  const showControls = hasCatalog;
  const yourGamesOnly = canFilterYourGames && filters.has('your_games');
  const notPlayedOnly = filters.has('not_played');
  const mobileOnly = filters.has('mobile');
  const filtersActive = yourGamesOnly || notPlayedOnly || mobileOnly;

  const awaitingSignals =
    catalogStatus === 'ready' && catalogEntries.length > 0 && catalogSortNeedsSignals(sortMode) && !signalsReady;
  // Wait for auth and the signed-in shelf before rendering the grid.
  const awaitingCreatorShelf = authLoading || (Boolean(viewerUid) && !creatorGamesReady);
  const catalogPending = catalogStatus === 'loading' || awaitingSignals || awaitingCreatorShelf || !featuredPoolReady;
  const layoutReady = catalogStatus === 'ready' && !awaitingSignals && !awaitingCreatorShelf;

  const { desiredOrder, displayedEntries, userOrderKey } = useCatalogOrdering({
    catalogEntries,
    sortMode,
    filters,
    signals,
    mySlugs,
    canFilterYourGames,
    viewerUid,
    recommendationsRefreshKey,
    layoutReady,
  });
  const {
    categoryFilter,
    clearCategoryFilter,
    shelfCategories,
    browseEntries,
    pageEntries,
    browsePageCount,
    clampedBrowsePage,
    scrollToShelf,
    jumpToAll,
    seeAllInCategory,
    changeBrowsePage,
  } = useCatalogBrowsing({ displayedEntries, userOrderKey });

  const {
    featuredEntry,
    spotlightEntries,
    bentoSelection,
    featuredMoreLikeThis,
    startHereEntries,
    continuePlayingEntries,
    partyEntries,
    recentlyAddedEntries,
    postPlayNextGames,
  } = useCuratedCatalogLists({
    catalogEntries,
    featuredPool,
    desiredOrder,
    newestSlugs: signals.newest,
    lastExitedGame,
  });

  // Also wait for the pool, or the rail shifts after it loads.
  const showCurated = layoutReady && hasCatalog && featuredPoolReady;

  const emptyMessage =
    yourGamesOnly && notPlayedOnly && (catalogEntries.length > 0 || mySlugs.size > 0)
      ? t('catalog.emptyYourGamesNotPlayed')
      : yourGamesOnly
        ? t('catalog.emptyYourGames')
        : notPlayedOnly && catalogEntries.length > 0
          ? t('catalog.emptyNotPlayed')
          : t('catalog.empty');
  const showEmpty = layoutReady && displayedEntries.length === 0;
  // Category filter emptied the shelf, but the wider catalog is not empty.
  const showCategoryEmpty =
    layoutReady && displayedEntries.length > 0 && categoryFilter !== null && browseEntries.length === 0;

  return (
    <>
      {showCurated && (
        <ArcadeCuratedRails
          featuredEntry={featuredEntry}
          spotlightEntries={spotlightEntries}
          bentoSelection={bentoSelection}
          featuredMoreLikeThis={featuredMoreLikeThis}
          allEntries={desiredOrder}
          shelfCategories={shelfCategories}
          onJumpToAll={jumpToAll}
          onScrollToShelf={scrollToShelf}
          startHereEntries={startHereEntries}
          continuePlayingEntries={continuePlayingEntries}
          partyEntries={partyEntries}
          recentlyAddedEntries={recentlyAddedEntries}
          lastExitedGame={lastExitedGame}
          postPlayNextGames={postPlayNextGames}
          onDismissPostPlay={onDismissPostPlay}
          mobileOnly={mobileOnly}
          onToggleMobile={() => toggleFilter('mobile')}
          statsMap={signals.stats}
          newThisWeek={signals.newThisWeek}
          onPlayGame={onPlayGame}
          onPlayTogether={onPlayTogether}
          onNavigate={onNavigate}
        />
      )}
      {showCurated && shelfCategories.length > 0 && (
        <ArcadeCategoryShelves
          shelfCategories={shelfCategories}
          onSeeAll={seeAllInCategory}
          onPlayGame={onPlayGame}
          onPlayTogether={onPlayTogether}
          statsMap={signals.stats}
          newThisWeek={signals.newThisWeek}
        />
      )}
      <section id="arcade" className={`arcade-section${catalogPending ? ' is-pending' : ''}`}>
        <div id="browse-everything" className="arcade-header">
          <div className="arcade-title-row">
            <h2 className="arcade-title">{t('catalog.browseEverything')}</h2>
          </div>
          {showControls ? (
            <ArcadeToolbar
              canFilterYourGames={canFilterYourGames}
              yourGamesOnly={yourGamesOnly}
              notPlayedOnly={notPlayedOnly}
              mobileOnly={mobileOnly}
              onToggleFilter={toggleFilter}
              sortMode={sortMode}
              sortMenuOpen={sortMenuOpen}
              sortMenuRef={sortMenuRef}
              onToggleSortMenu={toggleSortMenu}
              onSortChange={handleSortChange}
            />
          ) : null}
        </div>

        {categoryFilter ? (
          <div className="catalog-category-active">
            <span>{t('catalog.categoryFilterActive', { category: t(`catalog.categories.${categoryFilter}`) })}</span>
            <button type="button" className="catalog-category-clear" onClick={clearCategoryFilter}>
              {t('catalog.clearFilters')}
            </button>
          </div>
        ) : null}

        {catalogStatus === 'ready' && catalogError ? (
          <div className="catalog-refresh-error" role="status">
            <p className="catalog-refresh-error__text">{t('catalog.refreshError', { message: catalogError })}</p>
            <button type="button" className="secondary-btn catalog-refresh-error__retry" onClick={onRetryCatalog}>
              <PixelIcon name="undo" size={13} /> {t('catalog.retry')}
            </button>
          </div>
        ) : null}

        {catalogPending ? (
          <MascotMoment className="catalog-state" emotion="busy" size={56} title={t('mascot.busyAlt')}>
            <p>{t('catalog.loading')}</p>
          </MascotMoment>
        ) : catalogStatus === 'error' ? (
          <MascotMoment className="load-error" emotion="sad" size={64} title={t('mascot.sadAlt')}>
            <p className="error" role="alert">
              {t('catalog.error', { message: catalogError ?? t('errors.generic') })}
            </p>
            <button type="button" className="secondary-btn" onClick={onRetryCatalog}>
              <PixelIcon name="undo" size={13} /> {t('catalog.retry')}
            </button>
          </MascotMoment>
        ) : showEmpty ? (
          <MascotMoment className="catalog-state" emotion="curious" size={64} title={t('mascot.curiousAlt')}>
            <p>{emptyMessage}</p>
            {filtersActive && (catalogEntries.length > 0 || mySlugs.size > 0) ? (
              <button type="button" className="secondary-btn" onClick={clearFilters}>
                {t('catalog.clearFilters')}
              </button>
            ) : null}
          </MascotMoment>
        ) : showCategoryEmpty ? (
          <MascotMoment className="catalog-state" emotion="curious" size={64} title={t('mascot.curiousAlt')}>
            <p>{t('catalog.emptyCategory', { category: t(`catalog.categories.${categoryFilter}`) })}</p>
            <button type="button" className="secondary-btn" onClick={clearCategoryFilter}>
              {t('catalog.clearFilters')}
            </button>
          </MascotMoment>
        ) : (
          <>
            <div className="catalog-grid">
              {pageEntries.map((entry) => (
                <CatalogCard
                  key={entry.slug}
                  entry={entry}
                  isYours={mySlugs.has(entry.slug)}
                  stats={signals.stats?.get(entry.slug)}
                  isNewThisWeek={signals.newThisWeek?.has(entry.slug)}
                  onPlayGame={(game) => onPlayGame(game, 'grid')}
                  onPlayTogether={(game) => onPlayTogether(game, 'grid')}
                />
              ))}
            </div>
            {browsePageCount > 1 ? (
              <nav className="catalog-pager" aria-label={t('catalog.pagination.label')}>
                <button
                  type="button"
                  disabled={clampedBrowsePage === 1}
                  aria-label={t('catalog.pagination.prev')}
                  onClick={() => changeBrowsePage(Math.max(1, clampedBrowsePage - 1))}
                >
                  &larr;
                </button>
                {buildCatalogPageTokens(clampedBrowsePage, browsePageCount).map((token, index) =>
                  token === 'ellipsis' ? (
                    <span key={`ellipsis-${index}`} className="catalog-pager-ellipsis">
                      &hellip;
                    </span>
                  ) : (
                    <button
                      key={token}
                      type="button"
                      className={token === clampedBrowsePage ? 'is-active' : undefined}
                      aria-current={token === clampedBrowsePage ? 'page' : undefined}
                      aria-label={t('catalog.pagination.page', { page: token })}
                      onClick={() => changeBrowsePage(token)}
                    >
                      {token}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={clampedBrowsePage === browsePageCount}
                  aria-label={t('catalog.pagination.next')}
                  onClick={() => changeBrowsePage(Math.min(browsePageCount, clampedBrowsePage + 1))}
                >
                  &rarr;
                </button>
              </nav>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
