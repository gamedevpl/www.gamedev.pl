import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CatalogRail } from './surfaces/catalog/CatalogRail.js';
import type { CatalogEntry } from './catalog.js';
import { HeroPromptSection } from './HeroPromptSection.js';
import { CreateStepsList } from './CreateStepsList.js';
import { CreateBuilderLanes } from './CreateBuilderLanes.js';
import { CreateHandArrow, CreateWorkshopSide } from './CreateWorkshopSide.js';
import { PixelIcon } from './PixelIcon.js';
import type { PlatformBuilderAvailability } from './submissionApi.js';
import type { PlayVia } from './visitTelemetry.js';
import './create-page.css';
import './create-workshop.css';

type CreatePageProps = {
  initialPrompt: string;
  retryKey: string;
  catalogEntries: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  submissionStatus: 'idle' | 'refining' | 'loading';
  submissionError: string | null;
  onSubmitSpec: (concept: string, referenceImages?: string[]) => void;
  onPlatformBuilderAvailability: (availability: PlatformBuilderAvailability | undefined) => void;
  onNavigate?: (path: string) => void;
};

const SHOWCASE_LIMIT = 6;
const STARTER_KEYS = [
  ['rallyLabel', 'rallyPrompt'],
  ['brawlerLabel', 'brawlerPrompt'],
  ['fishingLabel', 'fishingPrompt'],
  ['rhythmLabel', 'rhythmPrompt'],
] as const;

// /create: A×C arcade creation workshop. No ETA anywhere on it, ever.
export function CreatePage({
  initialPrompt,
  retryKey,
  catalogEntries,
  onPlayGame,
  submissionStatus,
  submissionError,
  onSubmitSpec,
  onPlatformBuilderAvailability,
  onNavigate,
}: CreatePageProps) {
  const { t } = useTranslation();
  const [starterSeed, setStarterSeed] = useState<{ prompt: string; nonce: number } | null>(null);

  const showcaseEntries = useMemo(() => catalogEntries.slice(0, SHOWCASE_LIMIT), [catalogEntries]);
  const composerPrompt = starterSeed ? starterSeed.prompt : initialPrompt;
  const composerKey = starterSeed ? `${retryKey}:starter:${starterSeed.nonce}` : retryKey;

  return (
    <div className="create-page">
      <div className="create-workshop-wrap">
        <div className="create-workshop-glow" aria-hidden="true" />
        <div className="create-workshop-grid">
          <div className="create-stage-shell">
            <span className="create-sticker create-sticker--yellow" aria-hidden="true">
              {t('create.playableSticker')}
            </span>
            <span className="create-sticker create-sticker--turq" aria-hidden="true">
              {t('create.noSetupSticker')}
            </span>

            <div className="create-stage">
              <header className="create-intro">
                <h1 className="create-headline">{t('create.headline')}</h1>
                <p className="create-subhead">{t('create.subhead')}</p>
              </header>

              <div id="hero-prompt">
                <HeroPromptSection
                  key={composerKey}
                  initialPrompt={composerPrompt}
                  placeholder={t('create.composerPlaceholder')}
                  enableCatalogMatch={false}
                  submissionStatus={submissionStatus}
                  submissionError={submissionError}
                  onSubmitSpec={onSubmitSpec}
                  onPlatformBuilderAvailability={onPlatformBuilderAvailability}
                />
              </div>

              <div className="create-starters-block">
                <span className="create-starter-note" aria-hidden="true">
                  <CreateHandArrow />
                  <span>{t('create.tryStarterNote')}</span>
                </span>
                <div className="create-starter-chips">
                  {STARTER_KEYS.map(([labelKey, promptKey]) => (
                    <button
                      key={labelKey}
                      type="button"
                      className="create-starter-chip"
                      onClick={() =>
                        setStarterSeed((prev) => ({
                          prompt: t(`create.starters.${promptKey}`),
                          nonce: (prev?.nonce ?? 0) + 1,
                        }))
                      }
                    >
                      {t(`create.starters.${labelKey}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <CreateWorkshopSide sampleEntries={showcaseEntries} onPlayGame={onPlayGame} onNavigate={onNavigate} />
        </div>
      </div>

      <section className="create-steps" aria-labelledby="create-steps-heading">
        <h2 id="create-steps-heading" className="create-section-heading">
          {t('create.stepsHeading')}
        </h2>
        <CreateStepsList />
        <p className="create-notify-note">
          <PixelIcon name="signal" size={13} /> {t('create.notifyNote')}
        </p>
      </section>

      <CreateBuilderLanes onNavigate={onNavigate} />

      <CatalogRail
        heading={t('create.showcaseHeading')}
        entries={showcaseEntries}
        via="create_showcase"
        onPlayGame={onPlayGame}
      />
    </div>
  );
}
