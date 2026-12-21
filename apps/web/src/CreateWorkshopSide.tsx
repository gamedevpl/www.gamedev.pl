import { useCallback, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { catalogMediaUrl, defaultScreenshotIndex, type CatalogEntry } from './catalog.js';
import { connectPath } from './core/router.js';
import { Mascot } from './Mascot.js';
import { PixelIcon } from './PixelIcon.js';
import { useCliSurfaceEnabled } from './useCliSurfaceEnabled.js';
import type { PlayVia } from './visitTelemetry.js';

function gameThumb(entry: CatalogEntry, width: number): string | undefined {
  const screenshots = entry.media?.screenshots ?? [];
  const selected = screenshots[defaultScreenshotIndex(screenshots)];
  return selected ? catalogMediaUrl(entry.slug, selected.file, width) : undefined;
}

export function CreateHandArrow() {
  return (
    <svg className="create-hand-arrow" viewBox="0 0 36 22" width="30" height="18" fill="none" aria-hidden="true">
      <path d="M4 3 C 6 14, 15 18, 30 16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M24 11 L 31 16 L 24 20"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Tilted CLI/MCP companion card and Built Here mini-collage on /create.
export function CreateWorkshopSide({
  sampleEntries,
  onPlayGame,
  onNavigate,
}: {
  sampleEntries: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useTranslation();
  const cliOn = useCliSurfaceEnabled();

  const handleNav = useCallback(
    (path: string) => (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!path.includes('#')) window.scrollTo(0, 0);
      if (onNavigate) onNavigate(path);
      else window.location.href = path;
    },
    [onNavigate],
  );

  const builtSamples = sampleEntries.filter((e) => e.media?.screenshots?.length).slice(0, 2);
  const fallbackSamples = builtSamples.length > 0 ? builtSamples : sampleEntries.slice(0, 2);

  return (
    <div className="create-workshop-side">
      <div className="create-cli-shell">
        <span className="create-sticker create-sticker--coral" aria-hidden="true">
          {t('create.cliSticker')}
        </span>
        <span className="create-side-mascot" aria-hidden="true">
          <span className="create-side-bang">!</span>
          <Mascot emotion="happy" size={44} />
        </span>
        <aside className="create-agent-callout create-cli-card" aria-label={t('create.agentCalloutAria')}>
          <h2 className="create-cli-title">{t('create.bringAgentTitle')}</h2>
          {cliOn ? (
            <code className="create-cli-cmd">
              <span className="create-cli-prompt" aria-hidden="true">
                $
              </span>{' '}
              {`curl -fsSL ${window.location.origin}/install.sh | bash`}
            </code>
          ) : null}
          <div className="create-cli-pills">
            <span>{t('connect.clients.claudeCode')}</span>
            <span>{t('connect.clients.cursor')}</span>
            <span>{t('connect.clients.codex')}</span>
            <span>CLI</span>
          </div>
          <a href={connectPath()} className="create-cli-cta" onClick={handleNav(connectPath())}>
            <span>{t('create.agentCalloutLink')}</span>
            <PixelIcon name="arrowRight" size={12} />
          </a>
        </aside>
      </div>

      {fallbackSamples.length > 0 ? (
        <div className="create-built-card">
          <div className="create-built-head">{t('create.builtHereTitle')}</div>
          <div className="create-built-collage">
            {fallbackSamples.map((game, idx) => {
              const poster = gameThumb(game, 480);
              return (
                <button
                  key={game.slug}
                  type="button"
                  className={`create-built-thumb${idx === 0 ? ' is-left' : ' is-right'}`}
                  onClick={() => onPlayGame(game, 'create_showcase')}
                  aria-label={`${t('catalog.play')}: ${game.title}`}
                >
                  {poster ? <img src={poster} alt="" loading="lazy" /> : <span>{game.title}</span>}
                  <span className="create-built-play" aria-hidden="true">
                    <PixelIcon name="play" size={11} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
