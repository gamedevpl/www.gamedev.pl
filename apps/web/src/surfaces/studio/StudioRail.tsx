import type { MouseEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { AvatarAccountMenu } from '../../AvatarAccountMenu.js';
import { Mascot } from '../../Mascot.js';
import { NotificationBell } from '../../NotificationBell.js';
import { usePendingReviews } from '../../pendingReviews.js';
import { needsStudioAttention, type StudioShelfGame } from '../../studioShelf.js';
import { studioPath } from '../../core/router.js';
import { StudioCover } from './StudioCover.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import { StudioIcon, type StudioIconName } from './StudioIcon.js';
import { hasStudioHome, STUDIO_LIBRARY_PATH } from './studioHomeMatters.js';
import { isSetAside, useRailGames, useStudioShelfPrefs } from './studioShelfPrefs.js';
import { studioAddress } from './studioTabs.js';
import './studio-rail.css';

const RAIL_GAMES = 5;

export type StudioRailPlace = 'home' | 'library' | 'game' | 'none';

// Plain clicks stay in the app; modified ones open a tab.
function follow(run: () => void) {
  return (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    run();
  };
}

function RailLink({
  href,
  label,
  icon,
  current,
  raised,
  testId,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: StudioIconName;
  current?: boolean;
  raised?: boolean;
  testId: string;
  onNavigate: (path: string) => void;
}) {
  return (
    <a
      href={href}
      className={`studio-icon-btn${raised ? ' is-raised' : ''}`}
      aria-label={label}
      title={label}
      aria-current={current ? 'page' : undefined}
      data-testid={testId}
      onClick={follow(() => onNavigate(href))}
    >
      <StudioIcon name={icon} size={20} />
    </a>
  );
}

export function StudioAccountTools({
  onSearch,
  onNavigate,
}: {
  onSearch?: () => void;
  onNavigate: (path: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {onSearch ? (
        <button
          type="button"
          className="studio-icon-btn"
          data-testid="studio-cmd-trigger"
          aria-label={t('studioUi.rail.search')}
          title={`${t('studioUi.rail.search')} (Ctrl K)`}
          onClick={onSearch}
        >
          <StudioIcon name="search" size={20} />
        </button>
      ) : null}
      <NotificationBell />
      <AvatarAccountMenu
        onStudio={() => onNavigate('/studio')}
        onOpenSettings={openAccountSettings}
        onNavigate={onNavigate}
        includeLanguage
        compactTrigger
      />
    </>
  );
}

export function StudioLogo({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <a href="/" className="studio-rail-logo" aria-label="gamedev.pl" onClick={follow(() => onNavigate('/'))}>
      <Mascot className="mascot--logo" emotion="idle" size={36} title="gamedev.pl" />
    </a>
  );
}

export function StudioRail({
  games,
  activeToken,
  place,
  coverOf,
  onSelectGame,
  onSearch,
  onNavigate,
  children,
}: {
  games: readonly StudioShelfGame[];
  activeToken: string | null;
  place: StudioRailPlace;
  coverOf: StudioCoverOf;
  onSelectGame: (token: string) => void;
  onSearch?: () => void;
  onNavigate: (path: string) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const pendingReviews = usePendingReviews();
  const prefs = useStudioShelfPrefs();
  const shown = useRailGames(games, activeToken, RAIL_GAMES);

  return (
    <nav className="studio-rail" aria-label={t('studioUi.rail.aria')} data-testid="studio-project-rail">
      <StudioLogo onNavigate={onNavigate} />
      {hasStudioHome(games) ? (
        <RailLink
          href="/studio"
          label={t('studioUi.rail.start')}
          icon="home"
          current={place === 'home'}
          testId="studio-shelf-home"
          onNavigate={onNavigate}
        />
      ) : null}
      {shown.length > 0 ? <span className="studio-rail-line" aria-hidden="true" /> : null}
      {shown.map((game) => {
        const waits = needsStudioAttention(game, Date.now(), pendingReviews) && !isSetAside(prefs, game);
        const active = place === 'game' && game.token === activeToken;
        return (
          <a
            key={game.token}
            href={studioPath(studioAddress(game))}
            className="studio-rail-game"
            aria-label={waits ? t('studioUi.rail.waiting', { title: game.title }) : game.title}
            title={game.title}
            aria-current={active ? 'true' : undefined}
            data-testid="studio-rail-game"
            onClick={follow(() => onSelectGame(game.token))}
          >
            <StudioCover title={game.title} src={coverOf(game)} />
            {waits ? <span className="studio-rail-dot" aria-hidden="true" /> : null}
          </a>
        );
      })}
      {games.length >= RAIL_GAMES ? (
        <RailLink
          href={STUDIO_LIBRARY_PATH}
          label={t('studioUi.rail.all')}
          icon="grid"
          current={place === 'library'}
          testId="studio-library-open"
          onNavigate={onNavigate}
        />
      ) : null}
      <RailLink
        href="/create"
        label={t('studioPanel.shelf.newGame')}
        icon="plus"
        raised
        testId="studio-new-game"
        onNavigate={onNavigate}
      />
      <span className="studio-rail-space" />
      {children}
      <StudioAccountTools onSearch={onSearch} onNavigate={onNavigate} />
    </nav>
  );
}
