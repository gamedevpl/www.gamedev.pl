import { useTranslation } from 'react-i18next';
import { type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { CatalogRail, FeaturedGame } from './CatalogRail.js';
import { CatalogSearchBar } from './CatalogSearchBar.js';
import { HomeBentoShowcase } from './HomeBentoShowcase.js';
import { HomePostPlayStrip } from './HomePostPlayStrip.js';
import type { CatalogCategoryId } from './catalogCategory.js';
import type { CatalogShelf } from './useCatalogBrowsing.js';
import type { HomeBentoSelection } from './useCuratedCatalogLists.js';
import type { PlayVia } from '../../visitTelemetry.js';

// Featured hero, search, elevated category jumpbar, asymmetric bento, and rails.
export function ArcadeCuratedRails({
  featuredEntry,
  spotlightEntries = [],
  bentoSelection = null,
  featuredMoreLikeThis,
  allEntries,
  shelfCategories = [],
  onJumpToAll,
  onScrollToShelf,
  startHereEntries,
  continuePlayingEntries,
  partyEntries,
  recentlyAddedEntries,
  lastExitedGame,
  postPlayNextGames,
  onDismissPostPlay,
  mobileOnly,
  onToggleMobile,
  statsMap,
  newThisWeek,
  onPlayGame,
  onPlayTogether,
  onNavigate,
}: {
  featuredEntry: CatalogEntry | null;
  spotlightEntries?: CatalogEntry[];
  bentoSelection?: HomeBentoSelection | null;
  featuredMoreLikeThis: CatalogEntry[];
  allEntries: CatalogEntry[];
  shelfCategories?: CatalogShelf[];
  onJumpToAll?: () => void;
  onScrollToShelf?: (id: CatalogCategoryId) => void;
  startHereEntries: CatalogEntry[];
  continuePlayingEntries: CatalogEntry[];
  partyEntries: CatalogEntry[];
  recentlyAddedEntries: CatalogEntry[];
  lastExitedGame?: CatalogEntry | null;
  postPlayNextGames?: CatalogEntry[];
  onDismissPostPlay?: () => void;
  mobileOnly: boolean;
  onToggleMobile: () => void;
  statsMap?: ReadonlyMap<string, GameCommunityStats>;
  newThisWeek?: ReadonlySet<string>;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      {featuredEntry && (
        <div id="play-anchor">
          <FeaturedGame
            entry={featuredEntry}
            spotlightEntries={spotlightEntries}
            allEntries={allEntries}
            onPlayGame={onPlayGame}
            onPlayTogether={onPlayTogether}
            moreLikeThis={featuredMoreLikeThis}
            stats={statsMap?.get(featuredEntry.slug)}
            statsMap={statsMap}
            isNewThisWeek={newThisWeek?.has(featuredEntry.slug)}
            newThisWeek={newThisWeek}
          />
        </div>
      )}
      <CatalogSearchBar
        entries={allEntries}
        onPlayGame={onPlayGame}
        onNavigate={onNavigate}
        mobileOnly={mobileOnly}
        onToggleMobile={onToggleMobile}
      />
      {shelfCategories.length > 0 && onJumpToAll && onScrollToShelf ? (
        <nav className="catalog-jumpbar" aria-label={t('catalog.jumpBarLabel')}>
          <button type="button" className="jump-chip is-all" onClick={onJumpToAll}>
            <span className="jump-chip-dot is-all-dot" aria-hidden="true" />
            {t('catalog.jumpAll')}
          </button>
          {shelfCategories.map((shelf) => (
            <button key={shelf.id} type="button" className="jump-chip" onClick={() => onScrollToShelf(shelf.id)}>
              <span className={`jump-chip-dot cat-${shelf.id}`} aria-hidden="true" />
              {t(`catalog.categories.${shelf.id}`)}
            </button>
          ))}
        </nav>
      ) : null}
      {lastExitedGame && postPlayNextGames && postPlayNextGames.length > 0 && onDismissPostPlay ? (
        <HomePostPlayStrip
          lastGame={lastExitedGame}
          nextGames={postPlayNextGames}
          onPlayGame={onPlayGame}
          onDismiss={onDismissPostPlay}
        />
      ) : null}
      {bentoSelection ? (
        <HomeBentoShowcase
          selection={bentoSelection}
          statsMap={statsMap}
          newThisWeek={newThisWeek}
          onPlayGame={onPlayGame}
          onPlayTogether={onPlayTogether}
        />
      ) : null}
      <CatalogRail
        heading={t('catalog.rails.startHere')}
        entries={startHereEntries}
        via="rail_start_here"
        onPlayGame={onPlayGame}
        statsMap={statsMap}
        newThisWeek={newThisWeek}
      />
      <CatalogRail
        heading={t('catalog.rails.continuePlaying')}
        entries={continuePlayingEntries}
        via="rail_continue"
        onPlayGame={onPlayGame}
        statsMap={statsMap}
        newThisWeek={newThisWeek}
      />
      <CatalogRail
        id="party-rail"
        heading={t('catalog.rails.party')}
        entries={partyEntries}
        via="rail_party"
        onPlayGame={onPlayGame}
        onPlayTogether={onPlayTogether}
        headingAside={partyEntries.length > 0 ? String(partyEntries.length) : undefined}
        statsMap={statsMap}
        newThisWeek={newThisWeek}
      />
      <CatalogRail
        heading={t('catalog.rails.recentlyAdded')}
        entries={recentlyAddedEntries}
        via="rail_new"
        onPlayGame={onPlayGame}
        statsMap={statsMap}
        newThisWeek={newThisWeek}
      />
    </>
  );
}
