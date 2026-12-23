import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';
import type { StudioContainerProps } from './StudioContainer.js';
import { StudioShelfControls, StudioShelfList } from './StudioShelf.js';
import { hasStudioHome } from './studioHomeMatters.js';

export type RenderShelfSidebar = (
  onSelect: (token: string) => void,
  onNewGame: () => void,
  railAction?: ReactNode,
  onHome?: () => void,
) => ReactNode;

type ShelfProps = Pick<
  StudioContainerProps,
  | 'visibleGames'
  | 'shelfGames'
  | 'shelfSummaryCount'
  | 'shelfSearchId'
  | 'shelfSearchRef'
  | 'shelfQuery'
  | 'setShelfQuery'
  | 'shelfFilter'
  | 'setShelfFilter'
  | 'attentionCount'
  | 'liveCount'
  | 'selected'
  | 'shelfListEmptyLabel'
  | 'posterBySlug'
  | 'thumbByToken'
  | 'shelfPages'
>;

// Game list for the desktop rail and the phone drawer.
export function StudioShelfSidebar({
  visibleGames,
  shelfGames,
  shelfSummaryCount,
  shelfSearchId,
  shelfSearchRef,
  shelfQuery,
  setShelfQuery,
  shelfFilter,
  setShelfFilter,
  attentionCount,
  liveCount,
  selected,
  shelfListEmptyLabel,
  posterBySlug,
  thumbByToken,
  shelfPages,
  atHome,
  onSelect,
  onNewGame,
  onHome,
  railAction,
}: ShelfProps & {
  atHome: boolean;
  onSelect: (token: string) => void;
  onNewGame: () => void;
  onHome?: () => void;
  railAction?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const countLabel =
    visibleGames.length < shelfSummaryCount
      ? t('studioPanel.shelf.countTruncated', { shown: visibleGames.length, total: shelfSummaryCount })
      : t('studioPanel.shelf.count', { count: shelfSummaryCount });

  return (
    <>
      <div className="studio-shelf-bar">
        <span className="studio-shelf-count">{countLabel}</span>
        {railAction}
      </div>
      {onHome && hasStudioHome(shelfGames) ? (
        <button
          type="button"
          className="studio-shelf-home"
          data-testid="studio-shelf-home"
          aria-current={atHome ? 'page' : undefined}
          onClick={onHome}
        >
          <PixelIcon name="flag" size={12} /> {t('studioPanel.home.nav')}
        </button>
      ) : null}
      <button type="button" className="studio-shelf-new" data-testid="studio-new-game" onClick={onNewGame}>
        <PixelIcon name="sparkle" size={12} />{' '}
        <span className="studio-shelf-new-label">{t('studioPanel.shelf.newGame')}</span>
      </button>
      <StudioShelfControls
        searchInputId={shelfSearchId}
        searchRef={shelfSearchRef}
        query={shelfQuery}
        filter={shelfFilter}
        showTools={shelfGames.length > 1}
        attentionCount={attentionCount}
        liveCount={liveCount}
        totalCount={shelfSummaryCount}
        partial={shelfGames.length < shelfSummaryCount}
        onQueryChange={setShelfQuery}
        onFilterChange={setShelfFilter}
        onSelectFirst={() => {
          const first = visibleGames[0];
          if (first) onSelect(first.token);
        }}
      />
      <StudioShelfList
        games={visibleGames}
        allGames={shelfGames}
        selected={selected}
        locale={i18n.language}
        emptyLabel={shelfListEmptyLabel}
        posterBySlug={posterBySlug}
        thumbByToken={thumbByToken}
        onSelect={onSelect}
      />
      {shelfPages.hasMore ? (
        <div className="studio-shelf-truncated" data-testid="studio-shelf-load-more">
          {shelfPages.pending ? (
            <p role="status">{t('studioPanel.shelf.loadingMore')}</p>
          ) : (
            <>
              {shelfPages.failed ? <p role="alert">{t('studioPanel.shelf.loadMoreError')}</p> : null}
              <button type="button" className="studio-shelf-filter" onClick={shelfPages.loadMore}>
                {t('studioPanel.shelf.loadMore')}
              </button>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
