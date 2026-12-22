import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountDeletionControl } from './AccountDeletionControl.js';
import { NotificationSettingsPanel } from './NotificationSettingsPanel.js';
import { PixelIcon } from './PixelIcon.js';
import { RecipientCodePanel } from './RecipientCodePanel.js';
import { StudioCreatorAgentKeyPanel } from './surfaces/studio/StudioCreatorAgentKeyPanel.js';
import { StudioOAuthClientsPanel } from './surfaces/studio/StudioOAuthClientsPanel.js';
import { StudioPatPanel } from './surfaces/studio/StudioPatPanel.js';

type LegacyAccountSettingsSection = 'credentials' | 'notifications' | 'account';

export function AccountSettingsLegacyBody({ headingId }: { headingId: string }) {
  const { t } = useTranslation();
  const [section, setSection] = useState<LegacyAccountSettingsSection>('credentials');
  const sections: { id: LegacyAccountSettingsSection; icon: 'lock' | 'user' | 'signal'; label: string }[] = [
    { id: 'account', icon: 'user', label: t('creatorProfile.accountNavAccount') },
    { id: 'credentials', icon: 'lock', label: t('creatorProfile.accountNavCredentials') },
    { id: 'notifications', icon: 'signal', label: t('creatorProfile.accountNavNotifications') },
  ];

  return (
    <div className="account-settings-body">
      <nav className="account-settings-nav" aria-label={t('creatorProfile.accountSettings')}>
        {sections.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`account-settings-nav-item${section === entry.id ? ' is-active' : ''}`}
            aria-current={section === entry.id ? 'true' : undefined}
            data-section={entry.id}
            onClick={() => setSection(entry.id)}
          >
            <PixelIcon name={entry.icon} size={14} />
            {entry.label}
          </button>
        ))}
      </nav>
      <div className="account-settings-panel" data-section="credentials" hidden={section !== 'credentials'}>
        <p className="studio-rail-credentials-hint">{t('studioPanel.rail.credentialsHint')}</p>
        <div className="studio-rail-credentials-body">
          <StudioCreatorAgentKeyPanel />
          <StudioPatPanel />
          <StudioOAuthClientsPanel />
        </div>
      </div>
      <div className="account-settings-panel" data-section="notifications" hidden={section !== 'notifications'}>
        {section === 'notifications' ? <NotificationSettingsPanel /> : null}
      </div>
      <div className="account-settings-panel" data-section="account" hidden={section !== 'account'}>
        <RecipientCodePanel />
        <AccountDeletionControl labelledBy={`${headingId}-danger`} />
      </div>
    </div>
  );
}
