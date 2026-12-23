import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { StudioIcon } from './StudioIcon.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { recordStudioDetailsPaneOpened } from '../../visitTelemetry.js';
import { StudioConnectGuide } from './StudioConnectGuide.js';
import { StudioWorkspaceCheckoutPanel } from './StudioWorkspaceCheckoutPanel.js';
import './studio-manage.css';
import './studio-agent-panel.css';

// Building with your own tools: a working copy, an agent, account keys.
export function StudioAgentPanel({
  game,
  mediaToken,
  onSwitchToPlatform,
  onBackToChat,
}: {
  game: StudioShelfGame;
  mediaToken: string;
  onSwitchToPlatform: () => Promise<void>;
  onBackToChat: () => void;
}) {
  const { t } = useTranslation();
  const roundOpen = game.lastKnownStatus !== 'published' || mediaToken !== game.token;

  useEffect(() => recordStudioDetailsPaneOpened('connect'), []);

  return (
    <div className="studio-agent-panel" data-testid="studio-agent-panel">
      {roundOpen ? (
        <section className="studio-manage-card">
          <h4 className="studio-manage-card-title">{t('studioManage.cliGameTitle')}</h4>
          <StudioConnectGuide
            token={mediaToken}
            pending={false}
            unavailableLabel={t('studioPanel.rail.connectEmpty')}
            panel
            onSwitchToPlatform={onSwitchToPlatform}
          />
        </section>
      ) : (
        <section className="studio-manage-card studio-manage-keys-link" data-testid="studio-manage-start-round">
          <div className="studio-manage-keys-link-copy">
            <h4 className="studio-manage-card-title">{t('studioManage.cliGameTitle')}</h4>
            <p className="studio-manage-muted">{t('studioManage.connectPublishedHint')}</p>
          </div>
          <button type="button" className="secondary-btn" onClick={onBackToChat}>
            <StudioIcon name="wrench" size={12} /> {t('studioManage.openBuildToConnect')}
          </button>
        </section>
      )}

      {game.slug ? (
        <section className="studio-manage-card">
          <StudioWorkspaceCheckoutPanel slug={game.slug} />
        </section>
      ) : null}

      <section className="studio-manage-card studio-manage-keys-link" data-testid="studio-manage-keys-link">
        <div className="studio-manage-keys-link-copy">
          <h4 className="studio-manage-card-title">{t('studioManage.accountKeysTitle')}</h4>
          <p className="studio-manage-muted">{t('studioManage.accountKeysDesc')}</p>
        </div>
        <button type="button" className="secondary-btn" onClick={() => openAccountSettings('keys')}>
          <StudioIcon name="lock" size={12} /> {t('studioManage.openAccountKeys')}
        </button>
      </section>
    </div>
  );
}
