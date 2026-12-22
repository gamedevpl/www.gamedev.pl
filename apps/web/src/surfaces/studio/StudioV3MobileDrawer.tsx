import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { useAuth } from '../../AuthContext.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import { useModalFocusTrap } from '../../useModalFocusTrap.js';

export function StudioV3MobileDrawer({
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
    <div className="studio-v3-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        ref={drawerRef}
        className="studio-v3-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('studioV3.openDrawer')}
        data-testid="studio-v3-mobile-drawer"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="studio-v3-drawer-head">
          <strong>{t('studioPanel.shelf.heading')}</strong>
          <button
            type="button"
            className="studio-v3-drawer-close"
            data-testid="studio-v3-drawer-close"
            onClick={onClose}
            aria-label={t('studioPanel.close')}
          >
            <PixelIcon name="close" size={14} />
          </button>
        </div>

        <div className="studio-v3-drawer-body">
          {inviteInboxes}
          {shelfContent}
        </div>

        <footer className="studio-v3-drawer-foot">
          <div className="studio-v3-drawer-row">
            <span className="studio-v3-drawer-row-label">{t('studioV3.notificationsLabel')}</span>
            <NotificationBell />
          </div>

          <button
            type="button"
            className="studio-v3-drawer-action"
            data-testid="studio-v3-drawer-settings"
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

          <div className="studio-v3-drawer-row">
            <span className="studio-v3-drawer-row-label">{t('avatarMenu.language')}</span>
            <LanguageSwitcher />
          </div>

          <button
            type="button"
            className="studio-v3-drawer-action"
            onClick={() => {
              onClose();
              onNavigateHome();
            }}
          >
            <PixelIcon name="arrowLeft" size={14} />
            <span>{t('studioV3.backToSite')}</span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
