import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { useAuth } from '../../AuthContext.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';

export function StudioMobileDrawer({
  isOpen,
  onClose,
  onNavigateHome,
  shelfContent,
  inviteInboxes,
}: {
  isOpen: boolean;
  onClose: () => void;
  onNavigateHome: () => void;
  shelfContent: ReactNode;
  inviteInboxes: ReactNode;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const drawerRef = useRef<HTMLElement>(null);

  useModalFocusTrap(isOpen, drawerRef, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const displayName = user?.profileName || (user?.handle ? `@${user.handle}` : user?.name || 'User');

  return (
    <div className="studio-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        ref={drawerRef}
        className="studio-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('studioShell.openDrawer')}
        data-testid="studio-mobile-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="studio-drawer-head">
          <strong>{t('studioPanel.shelf.heading')}</strong>
          <button
            type="button"
            className="studio-drawer-close"
            data-testid="studio-drawer-close"
            onClick={onClose}
            aria-label={t('studioPanel.close')}
          >
            <PixelIcon name="close" size={14} />
          </button>
        </div>

        <div className="studio-drawer-body">
          {inviteInboxes}
          {shelfContent}
        </div>

        <footer className="studio-drawer-foot">
          <div className="studio-drawer-row">
            <span className="studio-drawer-row-label">{t('studioShell.notificationsLabel')}</span>
            <NotificationBell />
          </div>

          <button
            type="button"
            className="studio-drawer-action"
            data-testid="studio-drawer-settings"
            onClick={() => {
              onClose();
              openAccountSettings('profile');
            }}
          >
            <PixelIcon name="user" size={14} />
            <span>
              {displayName} · {t('avatarMenu.settings')}
            </span>
          </button>

          <div className="studio-drawer-row">
            <span className="studio-drawer-row-label">{t('avatarMenu.language')}</span>
            <LanguageSwitcher />
          </div>

          <button
            type="button"
            className="studio-drawer-action"
            onClick={() => {
              onClose();
              onNavigateHome();
            }}
          >
            <PixelIcon name="arrowLeft" size={14} />
            <span>{t('studioShell.backToSite')}</span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
