import { useTranslation } from 'react-i18next';
import './party-showcase.css';
import './party-bento.css';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import { gamePath } from '../../core/router.js';
import { Mascot } from '../../Mascot.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { PlayVia } from '../../visitTelemetry.js';
import { localizeGenre } from '../catalog/catalogGenreLocale.js';
import { PartyDiagram } from './PartyDiagram.js';

function partyPoster(entry: CatalogEntry | null, width: number): string | undefined {
  if (!entry) return undefined;
  const screenshots = entry.media?.screenshots ?? [];
  const selected = screenshots[defaultScreenshotIndex(screenshots)];
  return selected ? catalogMediaUrl(entry.slug, selected.file, width) : undefined;
}

function PartyHandArrow() {
  return (
    <svg className="party-hand-arrow" viewBox="0 0 42 26" width="36" height="22" fill="none" aria-hidden="true">
      <path d="M3 4 C 10 18, 22 21, 37 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M31 13 L 38 19 L 30 23"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const MINI_STEPS = [
  { num: '01', key: 'step1Short' },
  { num: '02', key: 'step2Short' },
  { num: '03', key: 'step3Short' },
] as const;

// Asymmetric Party hero with room stage beside TV+phone diagram.
export function PartyHeroStage({
  leadGame,
  onPlayGame,
  onPlayTogether,
}: {
  leadGame: CatalogEntry | null;
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
}) {
  const { t } = useTranslation();
  const poster = partyPoster(leadGame, 960);
  const maxPlayers = leadGame?.multiplayer?.maxPlayers ?? 4;

  return (
    <div className="party-hero-wrap">
      {poster ? <img className="party-hero-ambient" src={poster} alt="" aria-hidden="true" /> : null}
      <div className="party-hero-grid">
        <div className="party-hero-stage-shell">
          <span className="party-sticker party-sticker--players" aria-hidden="true">
            {t('party.playersBadge', { max: maxPlayers })}
          </span>
          <span className="party-sticker party-sticker--phones" aria-hidden="true">
            {t('party.phonesSticker')}
          </span>

          <header className="party-hero-stage">
            {poster ? <img className="party-hero-bg" src={poster} alt="" loading="eager" decoding="async" /> : null}
            <div className="party-hero-scrim" aria-hidden="true" />
            <div className="party-hero-body">
              <span className="party-kicker">
                <PixelIcon name="phone" size={12} /> {leadGame ? leadGame.title : t('party.badge')}
              </span>
              <h1 className="party-headline">{t('party.pageHeadline')}</h1>
              <p className="party-subhead">{t('party.pageSubhead')}</p>

              {leadGame ? (
                <div className="party-hero-cta-block">
                  <div className="party-hand-note" aria-hidden="true">
                    <span>{t('party.startRoomNote')}</span>
                    <PartyHandArrow />
                  </div>
                  <div className="party-hero-actions">
                    <button
                      type="button"
                      className="primary-btn party-hero-primary"
                      onClick={() => onPlayTogether(leadGame, 'party_page')}
                    >
                      <PixelIcon name="phone" size={14} /> {t('party.playTogetherQr')}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn party-hero-secondary"
                      onClick={() => onPlayGame(leadGame, 'party_page')}
                    >
                      <PixelIcon name="play" size={13} /> {t('party.playSolo')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </header>
        </div>

        <aside className="party-hero-side">
          <div className="party-diagram-shell">
            <span className="party-side-mascot" aria-hidden="true">
              <span className="party-side-bang">!</span>
              <Mascot emotion="happy" size={44} />
            </span>
            <div className="party-diagram-card">
              <PartyDiagram />
            </div>
          </div>

          <ol className="party-mini-steps" aria-label={t('party.howHeading')}>
            {MINI_STEPS.map((step) => (
              <li key={step.num} className="party-mini-step">
                <span className="party-mini-step-n" aria-hidden="true">
                  {step.num}
                </span>
                <strong className="party-mini-step-title">{t(`party.${step.key}`)}</strong>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

// Asymmetric Party Bento mosaic highlighting multiplayer rooms right below the hero.
export function PartyBentoGrid({
  entries,
  onPlayTogether,
}: {
  entries: CatalogEntry[];
  onPlayTogether: (game: CatalogEntry, via?: PlayVia) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (entries.length < 2) return null;

  const wide = entries[0]!;
  const tiles = entries.slice(1, 4);
  const widePoster = partyPoster(wide, 960);
  const wideMax = wide.multiplayer?.maxPlayers ?? 4;

  return (
    <section className="party-bento" aria-label={t('party.partyGridAria')}>
      <div className="party-bento-wide-wrap">
        <span className="party-sticker party-sticker--coral" aria-hidden="true">
          {t('catalog.spotlight.partySticker', { max: wideMax })}
        </span>
        <article className="party-bento-card party-bento-card--wide">
          <a
            className="party-bento-hit"
            href={`${gamePath(gamePageHandle(wide), wide.slug)}?via=party_page`}
            aria-label={`${wide.title} — ${t('catalog.openGame')}`}
          />
          {widePoster ? <img className="party-bento-img" src={widePoster} alt="" loading="lazy" /> : null}
          <div className="party-bento-scrim" aria-hidden="true" />
          <div className="party-bento-footer">
            <div className="party-bento-copy">
              <span className="party-bento-genre">{localizeGenre(wide.genre, locale)}</span>
              <h3 className="party-bento-title">
                {wide.title}
                <span className="party-bento-players"> — {t('party.playersBadge', { max: wideMax })}</span>
              </h3>
            </div>
            <button
              type="button"
              className="primary-btn party-bento-cta"
              onClick={() => onPlayTogether(wide, 'party_page')}
            >
              <PixelIcon name="phone" size={13} /> {t('party.playTogether')}
            </button>
          </div>
        </article>
      </div>

      {tiles.map((game, index) => {
        const poster = partyPoster(game, 480);
        const max = game.multiplayer?.maxPlayers ?? 4;
        return (
          <div key={game.slug} className="party-bento-tile-wrap">
            {index === 0 ? (
              <span className="party-sticker party-sticker--coral" aria-hidden="true">
                {max <= 2 ? t('party.duelSticker', { max }) : t('catalog.spotlight.partySticker', { max })}
              </span>
            ) : null}
            <article className="party-bento-card party-bento-card--tile">
              <a
                className="party-bento-hit"
                href={`${gamePath(gamePageHandle(game), game.slug)}?via=party_page`}
                aria-label={`${game.title} — ${t('catalog.openGame')}`}
              />
              {poster ? <img className="party-bento-img" src={poster} alt="" loading="lazy" /> : null}
              <div className="party-bento-scrim" aria-hidden="true" />
              <div className="party-bento-footer">
                <div className="party-bento-copy">
                  <h3 className="party-bento-title">{game.title}</h3>
                  <span className="party-bento-sub">{t('party.playersBadge', { max })}</span>
                </div>
                <button
                  type="button"
                  className="party-bento-circle"
                  aria-label={`${t('party.playTogether')}: ${game.title}`}
                  onClick={() => onPlayTogether(game, 'party_page')}
                >
                  <PixelIcon name="play" size={13} />
                </button>
              </div>
            </article>
          </div>
        );
      })}
    </section>
  );
}
