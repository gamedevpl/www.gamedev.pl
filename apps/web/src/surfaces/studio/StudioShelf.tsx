import { useTranslation } from 'react-i18next';
import { useMemo, useState, type RefObject } from 'react';
import { PixelIcon } from '../../PixelIcon.js';
import { usePendingReviews } from '../../pendingReviews.js';
import { formatRelativeTime } from '../../relativeTime.js';
import {
  isStudioGameShelfLive,
  studioGameInitials,
  studioShelfStatusKind,
  STUDIO_LIVE_STATUSES,
  type StudioShelfFilter,
  type StudioShelfGame,
  type StudioShelfStatusKind,
} from '../../studioShelf.js';

function statusToneFor(kind: StudioShelfStatusKind): 'live' | 'error' | 'preview' | 'warning' | 'pending' | 'muted' {
  switch (kind) {
    case 'live':
      return 'live';
    case 'needs_fixes':
      return 'error';
    case 'ready_to_submit':
    case 'publishing':
      return 'preview';
    case 'waiting_on_you':
      return 'warning';
    case 'building':
      return 'pending';
    default:
      return 'muted';
  }
}

export function StudioShelfThumb({
  title,
  src,
  building,
  live,
}: {
  title: string;
  src?: string;
  building: boolean;
  live: boolean;
}) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return (
      <span
        className={`studio-shelf-thumb${building ? ' is-live' : ''}${live ? ' is-published' : ''}`}
        aria-hidden="true"
      >
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className={`studio-shelf-mark${building ? ' is-live' : ''}${live ? ' is-published' : ''}`} aria-hidden="true">
      {studioGameInitials(title)}
    </span>
  );
}

export function StudioShelfControls({
  searchInputId,
  searchRef,
  query,
  filter,
  showTools,
  attentionCount,
  liveCount,
  totalCount,
  partial,
  onQueryChange,
  onFilterChange,
  onSelectFirst,
}: {
  searchInputId: string;
  searchRef?: RefObject<HTMLInputElement>;
  query: string;
  filter: StudioShelfFilter;
  showTools: boolean;
  attentionCount: number;
  liveCount: number;
  totalCount: number;
  partial: boolean;
  onQueryChange: (value: string) => void;
  onFilterChange: (value: StudioShelfFilter) => void;
  onSelectFirst?: () => void;
}) {
  const { t } = useTranslation();
  if (!showTools) return null;

  return (
    <div className="studio-shelf-tools">
      <label className="studio-shelf-search" htmlFor={searchInputId}>
        <PixelIcon name="search" size={12} />
        <span className="studio-sr-only">{t('studioPanel.shelf.searchLabel')}</span>
        <input
          id={searchInputId}
          ref={searchRef}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && onSelectFirst) {
              event.preventDefault();
              onSelectFirst();
            }
          }}
          placeholder={t('studioPanel.shelf.searchPlaceholder')}
          autoComplete="off"
        />
      </label>
      <div className="studio-shelf-filters" role="group" aria-label={t('studioPanel.shelf.filterAria')}>
        {(
          [
            ['all', t('studioPanel.shelf.filters.all'), totalCount],
            ['attention', t('studioPanel.shelf.filters.attention'), attentionCount],
            ['live', t('studioPanel.shelf.filters.live'), liveCount],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            className={`studio-shelf-filter${filter === id ? ' is-active' : ''}`}
            aria-pressed={filter === id}
            data-filter={id}
            onClick={() => onFilterChange(id)}
          >
            {label}
            <span className="studio-shelf-filter-count">
              {count}
              {partial && id !== 'all' ? '+' : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function StudioShelfList({
  games,
  allGames,
  selected,
  locale,
  emptyLabel,
  posterBySlug,
  thumbByToken,
  onSelect,
}: {
  games: StudioShelfGame[];
  allGames: StudioShelfGame[];
  selected: string | null;
  locale: string;
  emptyLabel: string;
  posterBySlug?: ReadonlyMap<string, string>;
  thumbByToken?: ReadonlyMap<string, string>;
  onSelect: (token: string) => void;
}) {
  const { t } = useTranslation();
  const pendingReviews = usePendingReviews();

  const descriptions = useMemo(() => {
    const groups = new Map<string, StudioShelfGame[]>();
    for (const game of allGames) {
      const title = game.title.trim().toLowerCase();
      const group = groups.get(title);
      if (group) group.push(game);
      else groups.set(title, [game]);
    }
    const labels = new Map<string, string>();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.forEach((game, index) => {
        labels.set(game.token, game.slug ?? t('studioPanel.shelf.untitledAddress', { number: index + 1 }));
      });
    }
    return labels;
  }, [allGames, t]);

  if (games.length === 0) {
    return emptyLabel ? <p className="studio-shelf-empty">{emptyLabel}</p> : null;
  }

  return (
    <ul className="studio-shelf-list">
      {games.map((game) => {
        const active = game.token === selected;
        const status = game.lastKnownStatus;
        const building = Boolean(status && STUDIO_LIVE_STATUSES.has(status));
        // Building wins the dot: a revise tip is still moving.
        const live = !building && isStudioGameShelfLive(game);
        const statusKind = studioShelfStatusKind(game);
        const statusLabel = t(`studioPanel.shelf.status.${statusKind}`);
        const statusTone = statusToneFor(statusKind);
        const reviewCount = (game.slug ? pendingReviews.get(game.slug) : undefined) ?? 0;
        const thumbSrc = (game.slug ? posterBySlug?.get(game.slug) : undefined) ?? thumbByToken?.get(game.token);
        return (
          <li key={game.token}>
            <button
              type="button"
              className={`studio-shelf-item${active ? ' is-active' : ''}${building ? ' is-live' : ''}${live ? ' is-published' : ''}`}
              onClick={() => onSelect(game.token)}
              aria-current={active ? 'true' : undefined}
              title={[game.title, descriptions.get(game.token)].filter(Boolean).join(' · ')}
            >
              <StudioShelfThumb
                key={thumbSrc ?? 'fallback'}
                title={game.title}
                src={thumbSrc}
                building={building}
                live={live}
              />
              <span className="studio-shelf-copy">
                <span className="studio-shelf-title">{game.title}</span>
                <span className={`studio-shelf-status is-${statusTone}`} data-status-kind={statusKind}>
                  <span className="studio-shelf-status-dot" aria-hidden="true" />
                  <span>{statusLabel}</span>
                </span>
                {reviewCount > 0 ? (
                  <span className="studio-shelf-reviews" data-testid={`studio-shelf-reviews-${game.token}`}>
                    {t('studioPanel.shelf.pendingReviews', { count: reviewCount })}
                  </span>
                ) : null}
                {descriptions.has(game.token) && (
                  <span className="studio-shelf-identifier">{descriptions.get(game.token)}</span>
                )}
                {game.viewerRole === 'editor' ? (
                  <span className="studio-shelf-role" data-testid={`studio-shelf-role-${game.token}`}>
                    {t('studioPanel.shelf.editorRole', {
                      name: game.ownerProfileName ?? t('studioPanel.members.ownerUnknown'),
                    })}
                  </span>
                ) : null}
              </span>
              <span className="studio-sr-only">
                {status ? t(`statusView.states.${status}.label`) : t('myGames.checking')} ·{' '}
                {formatRelativeTime(Date.parse(game.createdAt), locale)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
