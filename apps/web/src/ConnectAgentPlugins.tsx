import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CODING_AGENT_PLUGIN_TARGETS } from '@gamedevpl/contract';
import { ConnectSnippet } from './ConnectSnippet.js';

type Client = (typeof CODING_AGENT_PLUGIN_TARGETS)[number];
const LABELS: Record<Client, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  copilot: 'GitHub Copilot',
  antigravity: 'Antigravity',
  cursor: 'Cursor',
  gemini: 'Gemini CLI',
  opencode: 'OpenCode',
  vibe: 'Mistral Vibe',
  muse: 'Muse Code',
};

export function ConnectAgentPlugins() {
  const { t } = useTranslation();
  const [client, setClient] = useState<Client>('claude');
  return (
    <section id="plugins" className="connect-section">
      <h2 className="connect-section-title">{t('connectAgents.plugins.title')}</h2>
      <p className="connect-lead">
        {t('connectAgents.plugins.lead')} <a href="#cli">{t('connectAgents.plugins.installCli')}</a>
      </p>
      <div className="connect-chips" role="group" aria-label={t('connectAgents.plugins.client')}>
        {CODING_AGENT_PLUGIN_TARGETS.map((id) => (
          <button key={id} type="button" aria-pressed={client === id} onClick={() => setClient(id)}>
            {LABELS[id]}
          </button>
        ))}
      </div>
      <ConnectSnippet text={`gamedevpl plugins install ${client}`} />
      {client === 'vibe' && (
        <>
          <p>{t('connectAgents.plugins.vibe')}</p>
          <ConnectSnippet text="gamedevpl plugins configure vibe" />
        </>
      )}
      {client === 'muse' && <p>{t('connectAgents.plugins.muse')}</p>}
      <p>{t('connectAgents.plugins.key')}</p>
      <p>{t('connectAgents.plugins.restart')}</p>
      <details className="connect-details">
        <summary>{t('connectAgents.plugins.details')}</summary>
        <ConnectSnippet
          text={`gamedevpl plugins status ${client}\ngamedevpl plugins update ${client}\ngamedevpl plugins uninstall ${client}`}
        />
        <p className="connect-note">{t('connectAgents.plugins.update')}</p>
        <p className="connect-note">{t('connectAgents.plugins.preserve')}</p>
      </details>
    </section>
  );
}
