import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { AvatarAccountMenu } from '../../AvatarAccountMenu.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { Mascot } from '../../Mascot.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import { StudioEntryHub } from './StudioEntryHub.js';
import { StudioMobileDrawer } from './StudioMobileDrawer.js';
import './studio-bar.css';
import './studio-shell.css';
import './studio-mobile.css';

// Studio shell for loading, error, empty shelf, and missing game states.
export function StudioEmptyShell({
  shelfPending,
  shelfError,
  missingGame,
  hasGames,
  isCompact,
  drawerOpen,
  onDrawerOpenChange,
  hasPendingInboxes,
  abandonNotice,
  onDismissAbandonNotice,
  shelfSidebarNode,
  inviteInboxesNode,
  homeNode,
  onNavigate,
}: {
  shelfPending: boolean;
  shelfError: string | null;
  missingGame: boolean;
  hasGames: boolean;
  isCompact: boolean;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  hasPendingInboxes: boolean;
  abandonNotice: string | null;
  onDismissAbandonNotice: () => void;
  shelfSidebarNode: ReactNode;
  inviteInboxesNode: ReactNode;
  // Matters from all games; it holds the invites itself.
  homeNode?: ReactNode;
  onNavigate: (path: string) => void;
}) {
  const { t } = useTranslation();
  const [narrowLang, setNarrowLang] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1300);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setNarrowLang(window.innerWidth < 1300);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  const showRail = hasGames && !shelfPending && !shelfError;

  return (
    <div className="studio-shell" data-testid="studio-shell">
      <header className="studio-bar" data-testid="studio-header">
        <div className="studio-bar-left">
          {isCompact ? (
            <button
              type="button"
              className="studio-drawer-btn"
              aria-label={t('studioShell.openDrawer')}
              data-testid="studio-drawer-open"
              onClick={() => onDrawerOpenChange(true)}
            >
              <PixelIcon name="menu" size={16} />
              {hasPendingInboxes && !homeNode ? <span className="studio-dot" aria-hidden="true" /> : null}
            </button>
          ) : (
            <a
              href="/"
              className="studio-brand"
              aria-label="gamedev.pl"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                onNavigate('/');
              }}
            >
              <Mascot className="mascot--logo" emotion="idle" size={26} title="gamedev.pl" />
              <span className="studio-wordmark">
                gamedev<span className="turquoise">.pl</span>
              </span>
            </a>
          )}
          <span className="studio-game-title">{t('studioPanel.title')}</span>
        </div>

        <div className="studio-bar-right">
          {!isCompact ? (
            <>
              <NotificationBell />
              <div className="studio-lang-inline">
                <LanguageSwitcher />
              </div>
              <AvatarAccountMenu
                onStudio={() => onNavigate('/studio')}
                onOpenSettings={openAccountSettings}
                onNavigate={onNavigate}
                includeLanguage={narrowLang}
                compactTrigger
              />
            </>
          ) : null}
        </div>
      </header>

      {abandonNotice ? (
        <aside className="studio-abandon-notice" role="status" aria-live="polite">
          <PixelIcon name="trash" size={16} className="studio-abandon-notice__icon" />
          <p className="studio-abandon-notice__text">
            {t('studioPanel.overview.abandonNotice', { title: abandonNotice })}
          </p>
          <button
            type="button"
            className="studio-abandon-notice__close"
            onClick={onDismissAbandonNotice}
            aria-label={t('studioPanel.overview.abandonNoticeDismiss')}
            title={t('studioPanel.overview.abandonNoticeDismiss')}
          >
            <PixelIcon name="close" size={12} />
          </button>
        </aside>
      ) : null}

      <div className="studio-workspace">
        {showRail && !isCompact ? (
          <aside className="studio-project-rail" data-testid="studio-project-rail">
            {homeNode ? null : inviteInboxesNode}
            {shelfSidebarNode}
          </aside>
        ) : null}

        <div className="studio-main studio-empty-main">
          {shelfPending ? (
            <>
              <div className="studio-shell-pending" hidden />
              <p className="studio-empty">{t('studioPanel.loading')}</p>
            </>
          ) : shelfError ? (
            <p className="studio-empty studio-error">{shelfError}</p>
          ) : !hasGames ? (
            <StudioEntryHub
              mode="empty"
              onCreateGame={() => onNavigate('/create')}
              onConnectCli={() => onNavigate('/connect')}
              onBackHome={() => onNavigate('/')}
              inviteInboxes={inviteInboxesNode}
            />
          ) : missingGame ? (
            <p className="studio-empty studio-error">{t('studioPanel.gameNotFound')}</p>
          ) : (
            homeNode
          )}
        </div>
      </div>

      {showRail && isCompact && !drawerOpen && !homeNode ? <div hidden>{inviteInboxesNode}</div> : null}

      <StudioMobileDrawer
        isOpen={drawerOpen}
        onClose={() => onDrawerOpenChange(false)}
        onNavigateHome={() => onNavigate('/')}
        shelfContent={showRail ? shelfSidebarNode : null}
        inviteInboxes={showRail && isCompact && drawerOpen && !homeNode ? inviteInboxesNode : null}
      />
    </div>
  );
}
