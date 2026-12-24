import { useTranslation } from 'react-i18next';
import type { SettingsSection } from '@gamedevpl/contract';
import { AccountDeletionControl } from './AccountDeletionControl.js';
import { AccountIdentityCard } from './AccountIdentityCard.js';
import { AccountSettingsProfileSection } from './AccountSettingsProfileSection.js';
import { NotificationSettingsPanel } from './NotificationSettingsPanel.js';
import { PasskeysPanel } from './PasskeysPanel.js';
import { PixelIcon, type PixelIconName } from './PixelIcon.js';
import { RecipientCodePanel } from './RecipientCodePanel.js';
import { StudioCreatorProfileProvider } from './studioCreatorProfile.js';
import { StudioCreatorAgentKeyPanel } from './surfaces/studio/StudioCreatorAgentKeyPanel.js';
import { StudioOAuthClientsPanel } from './surfaces/studio/StudioOAuthClientsPanel.js';
import { StudioPatPanel } from './surfaces/studio/StudioPatPanel.js';

export function AccountSettingsModalBody({
  section,
  keysMounted,
  headingId,
  onSelectSection,
  onProfileSaved,
  onHandleChanged,
}: {
  section: SettingsSection;
  keysMounted: boolean;
  headingId: string;
  onSelectSection: (next: SettingsSection) => void;
  onProfileSaved?: () => void;
  onHandleChanged?: (handle: string) => void;
}) {
  const { t } = useTranslation();
  const sections: { id: SettingsSection; icon: PixelIconName; label: string }[] = [
    { id: 'profile', icon: 'user', label: t('settingsModal.navProfile') },
    { id: 'notifications', icon: 'signal', label: t('creatorProfile.accountNavNotifications') },
    { id: 'keys', icon: 'lock', label: t('settingsModal.navKeys') },
    { id: 'account', icon: 'wrench', label: t('creatorProfile.accountNavAccount') },
  ];

  return (
    <div className="account-settings-body account-settings-body--unified">
      <nav className="account-settings-nav" aria-label={t('creatorProfile.accountSettings')}>
        {sections.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`account-settings-nav-item${section === entry.id ? ' is-active' : ''}`}
            aria-current={section === entry.id ? 'true' : undefined}
            data-section={entry.id}
            onClick={() => onSelectSection(entry.id)}
          >
            <PixelIcon name={entry.icon} size={14} />
            {entry.label}
          </button>
        ))}
      </nav>

      <div className="account-settings-panel" data-section="profile" hidden={section !== 'profile'}>
        <StudioCreatorProfileProvider>
          <AccountSettingsProfileSection onSaved={onProfileSaved} onHandleChanged={onHandleChanged} />
        </StudioCreatorProfileProvider>
      </div>
      <div className="account-settings-panel" data-section="notifications" hidden={section !== 'notifications'}>
        {section === 'notifications' ? <NotificationSettingsPanel /> : null}
      </div>
      <div className="account-settings-panel" data-section="keys" hidden={section !== 'keys'}>
        {keysMounted ? (
          <>
            <p className="studio-rail-credentials-hint">{t('studioPanel.rail.credentialsHint')}</p>
            <div className="studio-rail-credentials-body">
              <StudioCreatorAgentKeyPanel />
              <StudioPatPanel />
              <StudioOAuthClientsPanel />
            </div>
          </>
        ) : null}
      </div>
      <div className="account-settings-panel" data-section="account" hidden={section !== 'account'}>
        <AccountIdentityCard onOpenProfile={() => onSelectSection('profile')} />
        <RecipientCodePanel />
        {section === 'account' ? <PasskeysPanel /> : null}
        <AccountDeletionControl labelledBy={`${headingId}-danger`} />
      </div>
    </div>
  );
}
