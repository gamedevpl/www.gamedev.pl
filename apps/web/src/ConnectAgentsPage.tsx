import { ConnectAgentPlugins } from './ConnectAgentPlugins.js';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConnectFilm } from './ConnectFilm.js';
import { ConnectSnippet } from './ConnectSnippet.js';
import { Mascot } from './Mascot.js';
import { PixelIcon } from './PixelIcon.js';
import { useCliSurfaceEnabled } from './useCliSurfaceEnabled.js';
import './connect-page-ac.css';

const MCP_PATH = '/api/mcp';
const CLAUDE_PLUGIN = 'https://github.com/gamedevpl/www.gamedev.pl/tree/master/listings/mcp/claude-plugin';
const MCP_REGISTRY = 'https://github.com/modelcontextprotocol/registry';

// Publicly playable without an account.
const GAMES = [
  ['trenchline-command', 'Trenchline Command'],
  ['cozycraft', 'Cozycraft'],
  ['winter-command', 'Winter Command'],
  ['neon-grand-prix', 'Neon Grand Prix'],
  ['ashenmere-online', 'Ashenmere Online'],
  ['biplane-skirmish', 'Biplane Skirmish'],
] as const;

const MCP_TOOLS = ['create_game', 'get_brief', 'submit_sources', 'get_gate_verdict'] as const;

type System = 'unix' | 'windows' | 'npm';

export function ConnectAgentsPage({ onBack, onStudio }: { onBack: () => void; onStudio: () => void }) {
  const { t } = useTranslation();
  const cliOn = useCliSurfaceEnabled();
  const [system, setSystem] = useState<System>('unix');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.gamedev.pl';
  const mcpUrl = `${origin}${MCP_PATH}`;
  const installers: Record<System, { label: string; command: string }> = {
    unix: { label: 'macOS / Linux', command: `curl -fsSL ${origin}/install.sh | bash` },
    windows: { label: 'Windows', command: `irm ${origin}/install.ps1 | iex` },
    npm: { label: 'npm', command: 'npm install -g gamedevpl' },
  };

  useEffect(() => {
    const scrollHash = (): void => {
      const id = window.location.hash.replace(/^#/, '');
      if (id === 'mcp' || id === 'cli' || id === 'plugins') {
        document.getElementById(id)?.scrollIntoView({ block: 'start' });
      }
    };
    scrollHash();
    window.addEventListener('hashchange', scrollHash);
    return () => window.removeEventListener('hashchange', scrollHash);
  }, []);

  return (
    <article className="connect-page">
      <button type="button" className="secondary-btn contact-back" onClick={onBack}>
        <PixelIcon name="close" size={12} /> {t('connectAgents.back')}
      </button>

      <header className="connect-hero">
        <div>
          <h1 className="connect-title">
            {t('connectAgents.title')} <em>{t('connectAgents.titleAccent')}</em>
          </h1>
          <p className="connect-intro">{t('connectAgents.intro')}</p>
        </div>
        <div className={`connect-start${cliOn ? '' : ' is-off'}`}>
          <span className="connect-start-mascot" aria-hidden="true">
            <Mascot emotion="excited" size={58} />
          </span>
          <ConnectSnippet text="npx gamedevpl" prompt />
          <p className="connect-note">{t('connectAgents.startNote')}</p>
        </div>
      </header>

      <ConnectFilm />

      <nav className="connect-ways" aria-label={t('connectAgents.jump')}>
        <a href="#cli">
          <PixelIcon name="code" size={20} />
          <strong>{t('connectAgents.cli.nav')}</strong>
          <span>{t('connectAgents.cli.way')}</span>
        </a>
        <a href="#mcp">
          <PixelIcon name="globe" size={20} />
          <strong>{t('connectAgents.mcp.nav')}</strong>
          <span>{t('connectAgents.mcp.way')}</span>
        </a>
        {cliOn && (
          <a href="#plugins">
            <PixelIcon name="bolt" size={20} />
            <strong>{t('connectAgents.plugins.nav')}</strong>
            <span>{t('connectAgents.plugins.way')}</span>
          </a>
        )}
      </nav>

      <section id="cli" className="connect-section">
        <h2 className="connect-section-title">{t('connectAgents.cli.title')}</h2>
        <p className="connect-lead">{t('connectAgents.cli.lead')}</p>
        {cliOn ? (
          <>
            <div className="connect-pair">
              <div className="connect-card">
                <h3>{t('connectAgents.cli.newTitle')}</h3>
                <p>{t('connectAgents.cli.newHint')}</p>
                <ConnectSnippet text={t('connectAgents.cli.newCommand')} />
              </div>
              <div className="connect-card">
                <h3>{t('connectAgents.cli.existingTitle')}</h3>
                <p>{t('connectAgents.cli.existingHint')}</p>
                <ConnectSnippet text={'npx gamedevpl games\nnpx gamedevpl connect <slug>'} />
              </div>
            </div>
            <div className="connect-install">
              <h3>{t('connectAgents.cli.installTitle')}</h3>
              <div className="connect-chips" role="group" aria-label={t('connectAgents.cli.installTitle')}>
                {(Object.keys(installers) as System[]).map((id) => (
                  <button key={id} type="button" aria-pressed={system === id} onClick={() => setSystem(id)}>
                    {installers[id].label}
                  </button>
                ))}
              </div>
              <ConnectSnippet text={installers[system].command} />
              <p className="connect-hint">{t('connectAgents.cli.installHint')}</p>
            </div>
            <details className="connect-details">
              <summary>{t('connectAgents.cli.details')}</summary>
              <ul className="connect-list">
                <li>{t('connectAgents.cli.login')}</li>
                <li>{t('connectAgents.cli.existingDraft')}</li>
                <li>{t('connectAgents.cli.afterConnect')}</li>
                <li>{t('connectAgents.cli.checkout')}</li>
              </ul>
            </details>
          </>
        ) : (
          <p className="connect-hint">{t('connectAgents.cli.installPending')}</p>
        )}
      </section>

      <section id="mcp" className="connect-section connect-section--split">
        <div>
          <h2 className="connect-section-title">{t('connectAgents.mcp.title')}</h2>
          <p className="connect-lead">{t('connectAgents.mcp.lead')}</p>
          <ConnectSnippet text={mcpUrl} />
          <p>{t('connectAgents.mcp.oauth')}</p>
          <ul className="connect-links">
            <li>
              {t('connectAgents.mcp.studio')}{' '}
              <button type="button" className="connect-inapp" onClick={onStudio}>
                {t('connectAgents.mcp.studioLink')}
              </button>
            </li>
            <li>
              <a href={CLAUDE_PLUGIN} target="_blank" rel="noreferrer noopener">
                {t('connectAgents.mcp.claude')}
              </a>
            </li>
            <li>
              <a href={MCP_REGISTRY} target="_blank" rel="noreferrer noopener">
                {t('connectAgents.mcp.registry')}
              </a>{' '}
              <code>pl.gamedev/creator</code>
            </li>
          </ul>
        </div>
        <div className="connect-calls">
          <p className="connect-calls-title">{t('connectAgents.mcp.callsTitle')}</p>
          <ol>
            {MCP_TOOLS.map((tool) => (
              <li key={tool}>
                <code>{tool}</code>
                <span>{t(`connectAgents.mcp.calls.${tool}`)}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {cliOn && <ConnectAgentPlugins />}

      <section className="connect-section" aria-labelledby="connect-games">
        <h2 id="connect-games" className="connect-section-title">
          {t('connectAgents.games.title')}
        </h2>
        <p className="connect-lead">{t('connectAgents.games.lead')}</p>
        <ul className="connect-games">
          {GAMES.map(([slug, title]) => (
            <li key={slug}>
              <a href={`/play/${slug}`}>
                <img src={`/media/connect/${slug}.webp`} alt="" width={480} height={270} loading="lazy" />
                <strong>{title}</strong>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <p className="connect-note connect-beta">{t('connectAgents.beta')}</p>
    </article>
  );
}
