import { useTranslation } from 'react-i18next';
import { type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { type CatalogCategoryId } from './catalogCategory.js';
import { CatalogRail } from './CatalogRail.js';
import { type CatalogShelf } from './useCatalogBrowsing.js';
import type { PlayVia } from '../../visitTelemetry.js';

// One rail per category below the fixed rails.
export function ArcadeCategoryShelves({
  shelfCategories,
  onSeeAll,
  onPlayGame,
  onPlayTogether,
  statsMap,
  newThisWeek,
}: {
  shelfCategories: CatalogShelf[];
  onSeeAll: (id: CatalogCategoryId) => void;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
  statsMap?: ReadonlyMap<string, GameCommunityStats>;
  newThisWeek?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();

  return (
    <>
      {shelfCategories.map((shelf) => (
        <div id={`shelf-${shelf.id}`} key={shelf.id} className={`catalog-shelf cat-${shelf.id}`}>
          <CatalogRail
            heading={t(`catalog.categories.${shelf.id}`)}
            entries={shelf.entries}
            via="shelf"
            onPlayGame={onPlayGame}
            onPlayTogether={onPlayTogether}
            onSeeAll={() => onSeeAll(shelf.id)}
            statsMap={statsMap}
            newThisWeek={newThisWeek}
          />
        </div>
      ))}
    </>
  );
}
