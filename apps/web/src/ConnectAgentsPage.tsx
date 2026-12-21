import { ConnectAgentPlugins } from './ConnectAgentPlugins.js';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Mascot } from './Mascot.js';
import { PixelIcon } from './PixelIcon.js';
import { useCliSurfaceEnabled } from './useCliSurfaceEnabled.js';
import './connect-page-ac.css';

const MCP_PATH = '/api/mcp';
const CLAUDE_PLUGIN = 'https://github.com/gamedevpl/www.gamedev.pl/tree/master/listings/mcp/claude-plugin';
const MCP_REGISTRY = 'https://github.com/modelcontextprotocol/registry';

export function ConnectAgentsPage({ onBack, onStudio }: { onBack: () => void; onStudio: () => void }) {
  const { t } = useTranslation();
  const cliOn = useCliSurfaceEnabled();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.gamedev.pl';
  const mcpUrl = `${origin}${MCP_PATH}`;
  const install = `curl -fsSL ${origin}/install.sh | bash`;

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
      <div className="connect-hero-shell">
        <span className="connect-hero-sticker" aria-hidden="true">
          MCP &amp; CLI
        </span>
        <span className="connect-hero-mascot" aria-hidden="true">
          <span className="connect-hero-bang">!</span>
          <Mascot emotion="happy" size={44} />
        </span>
        <header className="contact-header">
          <button type="button" className="secondary-btn contact-back" onClick={onBack}>
            <PixelIcon name="close" size={12} /> {t('connectAgents.back')}
          </button>
          <h1 className="contact-title">{t('connectAgents.title')}</h1>
          <p className="contact-intro">{t('connectAgents.intro')}</p>
        </header>
      </div>

      <nav className="connect-jump" aria-label={t('connectAgents.jump')}>
        {cliOn && <a href="#plugins">{t('connectAgents.plugins.nav')}</a>}
        <a href="#mcp">{t('connectAgents.mcp.nav')}</a>
        <a href="#cli">{t('connectAgents.cli.nav')}</a>
      </nav>

      {cliOn && <ConnectAgentPlugins />}

      <section id="mcp" className="connect-section">
        <h2 className="connect-section-title">
          <PixelIcon name="globe" size={16} /> {t('connectAgents.mcp.title')}
        </h2>
        <p>{t('connectAgents.mcp.lead')}</p>
        <pre className="connect-snippet" tabIndex={0}>
          {mcpUrl}
        </pre>
        <ul className="connect-list">
          <li>{t('connectAgents.mcp.oauth')}</li>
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
            </a>
            {' — '}
            <code>pl.gamedev/creator</code>
          </li>
        </ul>
        <p className="connect-note">{t('connectAgents.beta')}</p>
      </section>

      <section id="cli" className="connect-section">
        <h2 className="connect-section-title">
          <PixelIcon name="code" size={16} /> {t('connectAgents.cli.title')}
        </h2>
        <p>{t('connectAgents.cli.lead')}</p>
        {cliOn ? (
          <>
            <pre className="connect-snippet" tabIndex={0}>
              {`${install}\ngamedevpl login`}
            </pre>
            <p className="connect-hint">{t('connectAgents.cli.installHint')}</p>
            <p>{t('connectAgents.cli.login')}</p>
            <h3>{t('connectAgents.cli.newTitle')}</h3>
            <p>{t('connectAgents.cli.newHint')}</p>
            <pre className="connect-snippet" tabIndex={0}>
              gamedevpl
            </pre>
            <p>{t('connectAgents.cli.newPrompt')}</p>
            <h3>{t('connectAgents.cli.existingTitle')}</h3>
            <p>{t('connectAgents.cli.existingHint')}</p>
            <pre className="connect-snippet" tabIndex={0}>
              {'gamedevpl games\ngamedevpl connect <slug>'}
            </pre>
            <p>{t('connectAgents.cli.existingDraft')}</p>
            <p>{t('connectAgents.cli.afterConnect')}</p>
            <p>{t('connectAgents.cli.checkout')}</p>
          </>
        ) : (
          <p className="connect-hint">{t('connectAgents.cli.installPending')}</p>
        )}
      </section>
    </article>
  );
}
