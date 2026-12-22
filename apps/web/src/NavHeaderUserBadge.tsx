import { useTranslation } from 'react-i18next';
import type { SettingsSection } from '@gamedevpl/contract';
import type { User } from './AuthContext.js';
import { AvatarAccountMenu } from './AvatarAccountMenu.js';
import { creatorPath } from './core/router.js';
import { NotificationBell } from './NotificationBell.js';
import { PixelIcon } from './PixelIcon.js';
import { isStudioV3Enabled } from './surfaces/studio/useStudioV3Flag.js';

export function NavHeaderUserBadge({
  user,
  onStudio,
  onOpenSettings,
  onNavigate,
}: {
  user: User;
  onStudio: () => void;
  onOpenSettings: (section?: SettingsSection) => void;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useTranslation();
  if (isStudioV3Enabled(user)) {
    return (
      <div className="user-profile-badge">
        <NotificationBell />
        <AvatarAccountMenu onStudio={onStudio} onOpenSettings={onOpenSettings} onNavigate={onNavigate} />
      </div>
    );
  }

  return (
    <div className="user-profile-badge">
      <button
        type="button"
        className="user-avatar-btn"
        onClick={() => onOpenSettings()}
        aria-label={t('creatorProfile.accountSettings')}
        title={t('creatorProfile.accountSettings')}
      >
        {user.picture ? (
          <img src={user.picture} alt="" className="user-avatar" width={24} height={24} />
        ) : (
          <span className="user-avatar-placeholder">
            <PixelIcon name="user" size={16} />
          </span>
        )}
      </button>
      {user.handle ? (
        <a className="user-name user-name--profile" href={creatorPath(user.handle)}>
          {user.profileName || `@${user.handle}`}
        </a>
      ) : (
        <button type="button" className="user-name user-name--settings" onClick={() => onOpenSettings()}>
          {user.name || user.email || 'User'}
        </button>
      )}
      <NotificationBell />
    </div>
  );
}
