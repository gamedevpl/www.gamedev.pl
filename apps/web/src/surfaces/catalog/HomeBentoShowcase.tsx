import { inputLabelForCard } from './inputLabelForCard.js';
import { PlayPoster } from './PlayPoster.js';
import { useTranslation } from 'react-i18next';
import './home-bento.css';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import type { GameCommunityStats } from '../../recommendationStats.js';
import { gamePath } from '../../core/router.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { PlayVia } from '../../visitTelemetry.js';
import { formatSessionDuration, isMobilePlayable } from './catalogCardMeta.js';
import { localizeGenre } from './catalogGenreLocale.js';
import type { HomeBentoSelection } from './useCuratedCatalogLists.js';

function bentoPoster(entry: CatalogEntry, width: number): string | undefined {
  const screenshots = entry.media?.screenshots ?? [];
  const selected = screenshots[defaultScreenshotIndex(screenshots)];
  return selected ? catalogMediaUrl(entry.slug, selected.file, width) : undefined;
}

type HomeBentoShowcaseProps = {
  selection: HomeBentoSelection;
  statsMap?: ReadonlyMap<string, GameCommunityStats>;
  newThisWeek?: ReadonlySet<string>;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
};

// Asymmetric Concept A×C bento mosaic directly below search and category pills.
export function HomeBentoShowcase({
  selection,
  statsMap,
  newThisWeek,
  onPlayGame,
  onPlayTogether,
}: HomeBentoShowcaseProps) {
  const { t, i18n } = useTranslation();
  const language = (i18n.resolvedLanguage ?? i18n.language).toLowerCase().startsWith('pl') ? 'pl' : 'en';

  const { tall, party, compact } = selection;

  function formatFacts(entry: CatalogEntry): string {
    const parts: string[] = [];
    const inputs = inputLabelForCard(entry, t);
    if (inputs) parts.push(inputs);
    const duration = formatSessionDuration(statsMap?.get(entry.slug));
    if (duration) {
      parts.push(
        duration.key === 'underMinute'
          ? t('catalog.durationUnderMinute')
          : duration.key === 'tenPlus'
            ? t('catalog.durationTenPlus')
            : t('catalog.durationMinutes', { count: duration.count }),
      );
    }
    return parts.join(' · ');
  }

  const tallPoster = bentoPoster(tall, 800);
  const tallGenre = localizeGenre(tall.genre, language);
  const tallFacts = formatFacts(tall);
  const tallIsNew = Boolean(newThisWeek?.has(tall.slug));

  const partyPoster = bentoPoster(party, 960);
  const partyGenre = localizeGenre(party.genre, language);
  const partyFacts = formatFacts(party);
  const partySticker = party.multiplayer
    ? t('catalog.spotlight.partySticker', { max: party.multiplayer.maxPlayers })
    : partyGenre;

  return (
    <section className="home-bento" aria-label={t('catalog.spotlight.bentoAria')}>
      <div className="bento-tall-wrap">
        {tallIsNew ? (
          <span className="bento-sticker bento-sticker--new" aria-hidden="true">
            {t('catalog.newBadge')}
          </span>
        ) : null}
        <article className="bento-card bento-card--tall">
          <PlayPoster className="bento-hit-area" entry={tall} via="featured" onPlay={onPlayGame} />
          {tallPoster ? (
            <img className="bento-media" src={tallPoster} alt="" loading="lazy" decoding="async" />
          ) : (
            <div className="bento-media-fallback" aria-hidden="true">
              {tall.title.charAt(0)}
            </div>
          )}
          <div className="bento-scrim bento-scrim--tall" aria-hidden="true" />
          <div className="bento-footer">
            <div className="bento-copy">
              {tallGenre ? <span className="bento-genre">{tallGenre}</span> : null}
              <h3 className="bento-title">
                <a
                  href={`${gamePath(gamePageHandle(tall), tall.slug)}?via=featured`}
                  aria-label={`${tall.title} — ${t('catalog.openGame')}`}
                >
                  {tall.title}
                </a>
              </h3>
              {tallFacts ? <span className="bento-facts">{tallFacts}</span> : null}
            </div>
            <button
              type="button"
              className="bento-play-circle is-primary"
              aria-label={`${t('catalog.play')}: ${tall.title}`}
              onClick={() => onPlayGame(tall, 'featured')}
            >
              <PixelIcon name="play" size={16} />
            </button>
          </div>
        </article>
      </div>

      <div className="bento-party-wrap">
        {partySticker ? (
          <span
            className={`bento-sticker ${party.multiplayer ? 'bento-sticker--party' : 'bento-sticker--genre'}`}
            aria-hidden="true"
          >
            {partySticker}
          </span>
        ) : null}
        <article className="bento-card bento-card--party">
          <PlayPoster
            className="bento-hit-area"
            entry={party}
            via={party.multiplayer ? 'rail_party' : 'featured'}
            onPlay={onPlayGame}
          />
          {partyPoster ? (
            <img className="bento-media" src={partyPoster} alt="" loading="lazy" decoding="async" />
          ) : (
            <div className="bento-media-fallback" aria-hidden="true">
              {party.title.charAt(0)}
            </div>
          )}
          <div className="bento-scrim bento-scrim--party" aria-hidden="true" />
          <div className="bento-party-footer">
            <div className="bento-copy">
              <h3 className="bento-title bento-title--party">
                <a
                  href={`${gamePath(gamePageHandle(party), party.slug)}?via=${party.multiplayer ? 'rail_party' : 'featured'}`}
                  aria-label={`${party.title} — ${t('catalog.openGame')}`}
                >
                  {party.title}
                </a>
                {party.multiplayer ? (
                  <span className="bento-party-sub">
                    {' '}
                    — {t('party.playersBadge', { max: party.multiplayer.maxPlayers })}
                  </span>
                ) : null}
              </h3>
              {partyFacts ? <span className="bento-facts">{partyFacts}</span> : null}
            </div>
            <div className="bento-party-actions">
              <button
                type="button"
                className="primary-btn bento-play-pill"
                onClick={() => onPlayGame(party, party.multiplayer ? 'rail_party' : 'featured')}
              >
                <PixelIcon name="play" size={13} /> {t('catalog.play')}
              </button>
              {party.multiplayer ? (
                <button
                  type="button"
                  className="bento-party-together"
                  aria-label={`${t('party.playTogether')}: ${party.title}`}
                  title={t('party.playTogether')}
                  onClick={() => onPlayTogether(party, 'rail_party')}
                >
                  <PixelIcon name="phone" size={14} />
                </button>
              ) : null}
            </div>
          </div>
        </article>
      </div>

      {compact.map((card, index) => {
        const poster = bentoPoster(card, 640);
        const genre = localizeGenre(card.genre, language);
        const facts = formatFacts(card);
        const isNew = Boolean(newThisWeek?.has(card.slug));
        const isMobile = !isNew && index === 1 && isMobilePlayable(card);
        return (
          <div key={card.slug} className="bento-compact-wrap">
            {isNew ? (
              <span className="bento-sticker bento-sticker--coral" aria-hidden="true">
                {t('catalog.newBadge')}
              </span>
            ) : isMobile ? (
              <span className="bento-sticker bento-sticker--mobile" aria-hidden="true">
                {t('catalog.mobileBadge')}
              </span>
            ) : null}
            <article className="bento-card bento-card--compact">
              <PlayPoster className="bento-hit-area" entry={card} via="featured" onPlay={onPlayGame} />
              {poster ? (
                <img className="bento-media" src={poster} alt="" loading="lazy" decoding="async" />
              ) : (
                <div className="bento-media-fallback" aria-hidden="true">
                  {card.title.charAt(0)}
                </div>
              )}
              <div className="bento-scrim" aria-hidden="true" />
              <div className="bento-footer">
                <div className="bento-copy">
                  {genre ? <span className="bento-genre">{genre}</span> : null}
                  <h3 className="bento-title">
                    <a
                      href={`${gamePath(gamePageHandle(card), card.slug)}?via=featured`}
                      aria-label={`${card.title} — ${t('catalog.openGame')}`}
                    >
                      {card.title}
                    </a>
                  </h3>
                  {facts ? <span className="bento-facts">{facts}</span> : null}
                </div>
                <button
                  type="button"
                  className="bento-play-circle"
                  aria-label={`${t('catalog.play')}: ${card.title}`}
                  onClick={() => onPlayGame(card, 'featured')}
                >
                  <PixelIcon name="play" size={14} />
                </button>
              </div>
            </article>
          </div>
        );
      })}
    </section>
  );
}
