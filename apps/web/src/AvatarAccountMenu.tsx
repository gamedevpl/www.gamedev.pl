import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SettingsSection } from '@gamedevpl/contract';
import { useAuth } from './AuthContext.js';
import { creatorPath } from './core/router.js';
import { LanguageSwitcher } from './LanguageSwitcher.js';
import { PixelIcon } from './PixelIcon.js';

export function AvatarAccountMenu({
  onStudio,
  onOpenSettings,
  onNavigate,
  includeLanguage = false,
  compactTrigger = false,
}: {
  onStudio: () => void;
  onOpenSettings: (section?: SettingsSection) => void;
  onNavigate?: (path: string) => void;
  includeLanguage?: boolean;
  compactTrigger?: boolean;
}) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: Event) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const displayName = user.profileName || (user.handle ? `@${user.handle}` : user.name || user.email || 'User');
  const initial = displayName.replace(/^@/, '').charAt(0).toUpperCase() || '?';
  const showPhoto = Boolean(user.picture) && user.avatarMode !== 'letter';

  const openProfile = () => {
    setOpen(false);
    if (user.handle) {
      const path = creatorPath(user.handle);
      if (onNavigate) onNavigate(path);
      else window.location.assign(path);
    } else {
      onOpenSettings('profile');
    }
  };

  return (
    <div ref={rootRef} className={`avatar-account-menu${open ? ' is-open' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="user-avatar-btn avatar-account-trigger"
        data-testid="avatar-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('avatarMenu.openMenu')}
        title={displayName}
        onClick={() => setOpen((prev) => !prev)}
      >
        {showPhoto ? (
          <img src={user.picture} alt="" className="user-avatar" width={24} height={24} />
        ) : (
          <span className="user-avatar-placeholder avatar-account-monogram" aria-hidden="true">
            {initial}
          </span>
        )}
        {!compactTrigger ? <span className="avatar-account-name">{displayName}</span> : null}
        <PixelIcon name="chevronDown" size={10} />
      </button>

      {open ? (
        <div className="avatar-account-dropdown" role="menu" aria-label={t('avatarMenu.openMenu')}>
          <div className="avatar-account-head">
            <span className="avatar-account-head-name">{displayName}</span>
            <span className="avatar-account-head-sub">
              {user.handle ? `gamedev.pl/${user.handle}` : t('avatarMenu.noHandle')}
            </span>
          </div>

          {user.handle ? (
            <a
              href={creatorPath(user.handle)}
              role="menuitem"
              className="avatar-account-item"
              data-testid="avatar-menu-profile"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                openProfile();
              }}
            >
              <PixelIcon name="user" size={13} />
              {t('avatarMenu.myProfile')}
            </a>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="avatar-account-item"
              data-testid="avatar-menu-profile"
              onClick={openProfile}
            >
              <PixelIcon name="user" size={13} />
              {t('avatarMenu.claimHandle')}
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="avatar-account-item"
            onClick={() => {
              setOpen(false);
              onStudio();
            }}
          >
            <PixelIcon name="wrench" size={13} />
            {t('avatarMenu.myGames')}
          </button>

          <button
            type="button"
            role="menuitem"
            className="avatar-account-item"
            data-testid="avatar-menu-settings"
            onClick={() => {
              setOpen(false);
              onOpenSettings('profile');
            }}
          >
            <PixelIcon name="lock" size={13} />
            {t('avatarMenu.settings')}
          </button>

          {includeLanguage ? (
            <div className="avatar-account-lang">
              <span className="avatar-account-lang-label">{t('avatarMenu.language')}</span>
              <LanguageSwitcher />
            </div>
          ) : null}

          <div className="avatar-account-divider" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="avatar-account-item is-danger"
            onClick={() => {
              setOpen(false);
              void logout();
            }}
          >
            <PixelIcon name="close" size={13} />
            {t('header.signOut')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
