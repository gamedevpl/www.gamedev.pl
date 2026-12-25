import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';
import type { StudioCoverOf } from './useStudioCovers.js';
import { hasStudioHome, STUDIO_LIBRARY_PATH } from './studioHomeMatters.js';
import { StudioAbandonNotice } from './StudioMobileTabs.js';
import { StudioAccountTools, StudioLogo, StudioRail } from './StudioRail.js';
import { StudioSearchButton } from './StudioSearchButton.js';
import { StudioToastHost } from './StudioToast.js';
import { useStudioShortcuts } from './useStudioShortcuts.js';
import './studio-shell.css';
import './studio-mobile.css';
import './studio-theme.css';

const noMode = () => undefined;

// Studio without an open game: Start, all games, first game, loading, errors.
export function StudioEmptyShell({
  shelfPending,
  shelfError,
  missingGame,
  games,
  place,
  isCompact,
  coverOf,
  abandonNotice,
  onDismissAbandonNotice,
  onSelectGame,
  onNavigate,
  children,
}: {
  shelfPending: boolean;
  shelfError: string | null;
  missingGame: boolean;
  games: readonly StudioShelfGame[];
  place: 'home' | 'library' | 'none';
  isCompact: boolean;
  coverOf: StudioCoverOf;
  abandonNotice: string | null;
  onDismissAbandonNotice: () => void;
  onSelectGame: (token: string) => void;
  onNavigate: (path: string) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), []);
  const canSearch = games.length > 0;
  useStudioShortcuts({
    hasSlug: false,
    canCode: false,
    hasStats: false,
    disabled: !canSearch,
    stageMaximized: false,
    onToggleCommandPalette: togglePalette,
    onModeChange: noMode,
    onRestoreStage: noMode,
  });
  const onSearch = canSearch ? () => setPaletteOpen(true) : undefined;

  return (
    <div className="studio-shell" data-testid="studio-shell">
      {isCompact ? null : (
        <StudioRail
          games={games}
          activeToken={null}
          place={place}
          coverOf={coverOf}
          onSelectGame={onSelectGame}
          onSearch={onSearch}
          onNavigate={onNavigate}
        />
      )}
      <div className="studio-column">
        {isCompact && place !== 'library' ? (
          <header className="studio-topbar" data-testid="studio-topbar">
            <StudioLogo onNavigate={onNavigate} />
            <span className="studio-topbar-space" />
            <StudioAccountTools onNavigate={onNavigate} />
          </header>
        ) : null}
        {abandonNotice ? <StudioAbandonNotice title={abandonNotice} onDismiss={onDismissAbandonNotice} /> : null}
        <div className="studio-page" key={place}>
          {onSearch && place === 'home' ? (
            <div className="studio-page-search">
              <StudioSearchButton wide onSearch={onSearch} />
            </div>
          ) : null}
          {shelfPending ? (
            <div className="studio-page-note">
              <div className="studio-shell-pending" hidden />
              <p className="studio-empty">{t('studioPanel.loading')}</p>
            </div>
          ) : shelfError ? (
            <div className="studio-page-note">
              <p className="studio-empty studio-error" role="alert">
                {shelfError}
              </p>
            </div>
          ) : missingGame ? (
            <div className="studio-page-note">
              <p className="studio-empty studio-error">{t('studioPanel.gameNotFound')}</p>
              <button
                type="button"
                className="studio-cta is-main"
                onClick={() => onNavigate(hasStudioHome(games) ? '/studio' : STUDIO_LIBRARY_PATH)}
              >
                {t('studioUi.rail.all')}
              </button>
            </div>
          ) : (
            children
          )}
        </div>
      </div>
      <StudioCommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        games={games}
        activeGameToken={null}
        coverOf={coverOf}
        onSelectGame={onSelectGame}
        onOpenLibrary={() => onNavigate(STUDIO_LIBRARY_PATH)}
        onOpenSettings={() => openAccountSettings('profile')}
        onNewGame={() => onNavigate('/create')}
      />
      <StudioToastHost />
    </div>
  );
}
