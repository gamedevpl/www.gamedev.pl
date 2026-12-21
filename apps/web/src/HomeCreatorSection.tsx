import { type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import './home-creator-section.css';
import type { CatalogEntry } from './catalog.js';
import { connectPath, createPath } from './core/router.js';
import { HeroPromptSection } from './HeroPromptSection.js';
import { PixelIcon } from './PixelIcon.js';
import type { PlatformBuilderAvailability } from './submissionApi.js';
import type { PlayVia } from './visitTelemetry.js';

type HomeCreatorSectionProps = {
  retryKey: string;
  initialPrompt: string;
  catalogEntries: CatalogEntry[];
  onPlayGame: (entry: CatalogEntry, via?: PlayVia) => void;
  submissionStatus: 'idle' | 'refining' | 'loading';
  submissionError: string | null;
  onSubmitSpec: (concept: string, referenceImages?: string[]) => void;
  onPlatformBuilderAvailability: (availability: PlatformBuilderAvailability | undefined) => void;
  onNavigate: (path: string) => void;
};

// Lower-page creator ramp: idea composer plus CLI & MCP agent workflow.
export function HomeCreatorSection({
  retryKey,
  initialPrompt,
  catalogEntries,
  onPlayGame,
  submissionStatus,
  submissionError,
  onSubmitSpec,
  onPlatformBuilderAvailability,
  onNavigate,
}: HomeCreatorSectionProps) {
  const { t } = useTranslation();

  const openPath = (path: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!path.includes('#')) window.scrollTo(0, 0);
    onNavigate(path);
  };

  return (
    <section className="home-creator-section bottom-cta" aria-labelledby="home-creator-heading">
      <div className="home-creator-primary">
        <div className="home-creator-head">
          <span className="home-creator-kicker">
            <PixelIcon name="sparkle" size={12} /> {t('homeCreator.kicker')}
          </span>
          <h2 id="home-creator-heading" className="home-creator-headline">
            {t('homeCreator.headline')}
          </h2>
          <p className="home-creator-sub">{t('homeCreator.sub')}</p>
        </div>

        <div id="hero-prompt" className="home-creator-composer">
          <HeroPromptSection
            key={retryKey}
            initialPrompt={initialPrompt}
            autoFocus={false}
            enableCatalogMatch={false}
            placeholder={t('homeCreator.promptPlaceholder')}
            catalogEntries={catalogEntries}
            onPlayGame={onPlayGame}
            onNavigate={onNavigate}
            submissionStatus={submissionStatus}
            submissionError={submissionError}
            onSubmitSpec={onSubmitSpec}
            onPlatformBuilderAvailability={onPlatformBuilderAvailability}
          />
        </div>

        <a href={createPath()} className="home-creator-guide-link" onClick={openPath(createPath())}>
          {t('homeCreator.openCreate')} <PixelIcon name="arrowRight" size={12} />
        </a>
      </div>

      <aside className="home-creator-dev" aria-label={t('homeCreator.devTitle')}>
        <div className="home-creator-dev-head">
          <span className="home-creator-dev-icon" aria-hidden="true">
            <PixelIcon name="code" size={18} />
          </span>
          <h3 className="home-creator-dev-title">{t('homeCreator.devTitle')}</h3>
        </div>
        <p className="home-creator-dev-sub">{t('homeCreator.devSub')}</p>
        <div className="home-creator-chips">
          <a href={connectPath('cli')} className="home-creator-chip" onClick={openPath(connectPath('cli'))}>
            gamedevpl CLI
          </a>
          <a href={connectPath('mcp')} className="home-creator-chip" onClick={openPath(connectPath('mcp'))}>
            {t('connect.clients.claudeCode')}
          </a>
          <a href={connectPath('mcp')} className="home-creator-chip" onClick={openPath(connectPath('mcp'))}>
            {t('connect.clients.codex')}
          </a>
          <a href={connectPath('mcp')} className="home-creator-chip" onClick={openPath(connectPath('mcp'))}>
            {t('connect.clients.cursor')}
          </a>
          <a href={connectPath('mcp')} className="home-creator-chip" onClick={openPath(connectPath('mcp'))}>
            MCP
          </a>
        </div>
        <div className="home-creator-dev-actions">
          <a href={connectPath()} className="secondary-btn home-creator-dev-btn" onClick={openPath(connectPath())}>
            <PixelIcon name="code" size={13} /> {t('homeCreator.devCta')} <PixelIcon name="arrowRight" size={12} />
          </a>
          <div className="home-creator-dev-links">
            <a href={connectPath('cli')} onClick={openPath(connectPath('cli'))}>
              {t('homeCreator.devCli')}
            </a>
            <span aria-hidden="true">·</span>
            <a href={connectPath('mcp')} onClick={openPath(connectPath('mcp'))}>
              {t('homeCreator.devMcp')}
            </a>
          </div>
        </div>
      </aside>
    </section>
  );
}
