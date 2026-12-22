import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { AvatarAccountMenu } from '../../AvatarAccountMenu.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { Mascot } from '../../Mascot.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import { StudioV3MobileDrawer } from './StudioV3MobileDrawer.js';
import './studio-v3-bar.css';
import './studio-v3-shell.css';
import './studio-v3-mobile.css';

// Studio shell for loading, error, empty shelf, and missing game states.
export function StudioV3EmptyShell({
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
    <div className="studio-v3-shell" data-testid="studio-v3-shell">
      <header className="studio-v3-bar" data-testid="studio-v3-header">
        <div className="studio-v3-bar-left">
          {isCompact ? (
            <button
              type="button"
              className="studio-v3-drawer-btn"
              aria-label={t('studioV3.openDrawer')}
              data-testid="studio-v3-drawer-open"
              onClick={() => onDrawerOpenChange(true)}
            >
              <PixelIcon name="menu" size={16} />
              {hasPendingInboxes ? <span className="studio-v3-dot" aria-hidden="true" /> : null}
            </button>
          ) : (
            <a
              href="/"
              className="studio-v3-brand"
              aria-label="gamedev.pl"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                onNavigate('/');
              }}
            >
              <Mascot className="mascot--logo" emotion="idle" size={26} title="gamedev.pl" />
              <span className="studio-v3-wordmark">
                gamedev<span className="turquoise">.pl</span>
              </span>
            </a>
          )}
          <span className="studio-v3-game-title">{t('studioPanel.title')}</span>
        </div>

        <div className="studio-v3-bar-right">
          {!isCompact ? (
            <>
              <NotificationBell />
              <div className="studio-v3-lang-inline">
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

      <div className="studio-v3-workspace">
        {showRail && !isCompact ? (
          <aside className="studio-v3-project-rail" data-testid="studio-v3-project-rail">
            {inviteInboxesNode}
            {shelfSidebarNode}
          </aside>
        ) : null}

        <div className="studio-v3-main studio-v3-empty-main">
          {shelfPending ? (
            <>
              <div className="studio-shell-pending" hidden />
              <p className="studio-empty">{t('studioPanel.loading')}</p>
            </>
          ) : shelfError ? (
            <p className="studio-empty studio-error">{shelfError}</p>
          ) : !hasGames ? (
            <div className="studio-empty-state">
              <p>{t('studioPanel.empty')}</p>
              <button type="button" className="primary-btn" onClick={() => onNavigate('/')}>
                <PixelIcon name="sparkle" size={14} /> {t('studioPanel.createFirst')}
              </button>
              {inviteInboxesNode}
            </div>
          ) : missingGame ? (
            <p className="studio-empty studio-error">{t('studioPanel.gameNotFound')}</p>
          ) : null}
        </div>
      </div>

      {showRail && isCompact && !drawerOpen ? <div hidden>{inviteInboxesNode}</div> : null}

      <StudioV3MobileDrawer
        isOpen={drawerOpen}
        onClose={() => onDrawerOpenChange(false)}
        onNavigateHome={() => onNavigate('/')}
        shelfContent={showRail ? shelfSidebarNode : null}
        inviteInboxes={showRail && isCompact && drawerOpen ? inviteInboxesNode : null}
      />
    </div>
  );
}
