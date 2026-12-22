import { useTranslation } from 'react-i18next';
import { catalogMediaUrl, type CatalogEntry } from './catalog.js';
import type { GamePage as GamePageData } from './gamePageApi.js';
import type { gameSocialLinks } from './gameVideos.js';
import { PixelIcon } from './PixelIcon.js';

type Screenshot = NonNullable<NonNullable<CatalogEntry['media']>['screenshots']>[number];
type SocialLinks = ReturnType<typeof gameSocialLinks>;
type Publisher = NonNullable<GamePageData['publisher']>;

// Pixel-notched gameplay media stage with die-cut stickers and moment thumbs.
export function GamePageMediaStage({
  slug,
  entry,
  genreLabel,
  screenshot,
  screenshots,
  onPlay,
  onSelectScreenshot,
}: {
  slug: string;
  entry: CatalogEntry;
  genreLabel: string;
  screenshot: Screenshot | null;
  screenshots: Screenshot[];
  onPlay: () => void;
  onSelectScreenshot: (file: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="game-page-media-col">
      <div className="game-page-preview-shell">
        {genreLabel ? (
          <span className="game-page-sticker game-page-sticker--genre" aria-hidden="true">
            {genreLabel}
          </span>
        ) : null}
        <span className="game-page-sticker game-page-sticker--play" aria-hidden="true">
          {entry.multiplayer
            ? t('catalog.spotlight.partySticker', { max: entry.multiplayer.maxPlayers })
            : t('gamePage.instantPlaySticker')}
        </span>

        <button
          type="button"
          className="game-page-preview"
          onClick={onPlay}
          aria-label={t('gamePage.playPreview', { title: entry.title })}
        >
          {screenshot ? (
            <img src={catalogMediaUrl(slug, screenshot.file, 1280)} alt="" decoding="async" />
          ) : entry.media?.video ? (
            <video
              src={catalogMediaUrl(slug, entry.media.video)}
              muted
              playsInline
              preload="metadata"
              aria-hidden="true"
            />
          ) : (
            <span className="game-page-preview-empty" aria-hidden="true">
              <PixelIcon name="play" size={28} />
            </span>
          )}
          <span className="game-page-preview-cta">
            <PixelIcon name="play" size={14} /> {t('gamePage.openTheater')}
          </span>
        </button>
      </div>

      {screenshots.length > 1 ? (
        <section className="game-page-screenshots" aria-labelledby="game-page-screenshots-title">
          <h2 id="game-page-screenshots-title" className="game-page-screenshots-sr">
            {t('gamePage.screenshots')}
          </h2>
          <div className="game-page-screenshot-grid">
            {screenshots.map((candidate, index) => (
              <button
                key={candidate.file}
                type="button"
                className={`game-page-screenshot${candidate.file === screenshot?.file ? ' is-selected' : ''}`}
                onClick={() => onSelectScreenshot(candidate.file)}
                aria-label={t('gamePage.viewScreenshot', { number: index + 1 })}
                aria-pressed={candidate.file === screenshot?.file}
              >
                <img
                  src={catalogMediaUrl(slug, candidate.file, 320)}
                  alt=""
                  width={320}
                  height={180}
                  loading="lazy"
                  decoding="async"
                />
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

// Secondary outbound links for videos and source code.
export function GamePageLinksRow({ social, source }: { social: SocialLinks; source?: string }) {
  const { t } = useTranslation();
  if (!social && !source) return null;
  return (
    <div className="game-page-links-row">
      {social ? (
        <p className="game-page-videos">
          <PixelIcon name="play" size={12} /> {t('gamePage.videos')}{' '}
          {social.youtube ? (
            <>
              <a href={social.youtube} target="_blank" rel="noreferrer noopener">
                YouTube
              </a>
              {' · '}
            </>
          ) : null}
          <a href={social.x} target="_blank" rel="noreferrer noopener">
            X
          </a>
        </p>
      ) : null}
      {source ? (
        <p className="game-page-videos">
          <PixelIcon name="code" size={12} />{' '}
          <a href={source} target="_blank" rel="noreferrer noopener">
            {t('gamePage.source')}
          </a>
        </p>
      ) : null}
    </div>
  );
}

// Legal publisher disclosures for store-lane games.
export function GamePagePublisherSection({ publisher }: { publisher: Publisher }) {
  const { t } = useTranslation();
  return (
    <section className="game-page-controls" aria-labelledby="game-page-publisher-title">
      <h2 id="game-page-publisher-title">{t('player.publisher.title')}</h2>
      <dl className="game-page-publisher">
        <dt>{t('player.publisher.legalName')}</dt>
        <dd>{publisher.legalName}</dd>
        <dt>{t('player.publisher.legalNameEn')}</dt>
        <dd>{publisher.legalNameEn}</dd>
        <dt>{t('player.publisher.registrationNumber')}</dt>
        <dd>{publisher.registrationNumber}</dd>
        <dt>{t('player.publisher.registeredAddress')}</dt>
        <dd>{publisher.registeredAddress}</dd>
      </dl>
    </section>
  );
}
