import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './catalog-search.css';
import { catalogMediaUrl, defaultScreenshotIndex, gamePageHandle, type CatalogEntry } from '../../catalog.js';
import { createPath, gamePath } from '../../core/router.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { PlayVia } from '../../visitTelemetry.js';
import { inferInputModes, isMobilePlayable } from './catalogCardMeta.js';
import { localizeGenre } from './catalogGenreLocale.js';
import { searchCatalogEntries } from './catalogSearch.js';

type CatalogSearchBarProps = {
  entries: CatalogEntry[];
  onPlayGame: (game: CatalogEntry, via?: PlayVia) => void;
  onNavigate?: (path: string) => void;
  mobileOnly: boolean;
  onToggleMobile: () => void;
};

// Plain game search on home: zero AI framing, instant playable matches.
export function CatalogSearchBar({
  entries,
  onPlayGame,
  onNavigate,
  mobileOnly,
  onToggleMobile,
}: CatalogSearchBarProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const [query, setQuery] = useState('');
  const [vectorState, setVectorState] = useState<{ query: string; match: CatalogEntry | null }>({
    query: '',
    match: null,
  });

  const trimmed = query.trim();
  const localMatches = useMemo(() => searchCatalogEntries(trimmed, entries), [trimmed, entries]);
  const needsVector = trimmed.length >= 3 && localMatches.length === 0;
  const isSearching = needsVector && vectorState.query !== trimmed;

  useEffect(() => {
    if (!needsVector) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/catalog/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { match?: CatalogEntry | null; score?: number } | null) => {
          if (data?.match && typeof data.score === 'number' && data.score >= 0.55) {
            const full = entries.find((item) => item.slug === data.match?.slug);
            setVectorState({ query: trimmed, match: full ? { ...full, ...data.match } : data.match });
            return;
          }
          setVectorState({ query: trimmed, match: null });
        })
        .catch(() => {
          if (!controller.signal.aborted) setVectorState({ query: trimmed, match: null });
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, entries, needsVector]);

  const results = useMemo(() => {
    if (localMatches.length > 0) return localMatches;
    if (needsVector && vectorState.query === trimmed && vectorState.match) return [vectorState.match];
    return [];
  }, [localMatches, needsVector, vectorState, trimmed]);

  const showPanel = trimmed.length >= 2;

  return (
    <section className="catalog-search-section" aria-label={t('catalog.search.aria')}>
      <div className="catalog-search-row">
        <div className="catalog-search-bar" role="search">
          <span className="catalog-search-icon" aria-hidden="true">
            <PixelIcon name="search" size={16} />
          </span>
          <input
            type="search"
            className="catalog-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                setQuery('');
              }
            }}
            placeholder={t('catalog.search.placeholder')}
            aria-label={t('catalog.search.aria')}
            autoComplete="off"
          />
          {query ? (
            <button
              type="button"
              className="catalog-search-clear"
              onClick={() => setQuery('')}
              aria-label={t('catalog.search.clear')}
              title={t('catalog.search.clear')}
            >
              <PixelIcon name="close" size={13} />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className={`catalog-search-chip${mobileOnly ? ' is-active' : ''}`}
          aria-pressed={mobileOnly}
          onClick={onToggleMobile}
        >
          <PixelIcon name="phone" size={13} /> {t('catalog.filter.mobile')}
        </button>
      </div>

      {showPanel ? (
        <div className="catalog-search-results" role="region" aria-live="polite">
          {isSearching ? (
            <p className="catalog-search-status">{t('catalog.search.searching')}</p>
          ) : results.length > 0 ? (
            <>
              <div className="catalog-search-results-head">
                <span>{t('catalog.search.resultsCount', { count: results.length })}</span>
              </div>
              <div className="catalog-search-grid">
                {results.map((entry) => {
                  const screenshots = entry.media?.screenshots ?? [];
                  const shot = screenshots[defaultScreenshotIndex(screenshots)];
                  const poster = shot ? catalogMediaUrl(entry.slug, shot.file, 320) : undefined;
                  const inputs = inferInputModes(entry)
                    .map((mode) => t(`catalog.input.${mode}`))
                    .join(' · ');
                  return (
                    <article key={entry.slug} className="catalog-search-card">
                      <a
                        className="catalog-search-thumb"
                        href={`${gamePath(gamePageHandle(entry), entry.slug)}?via=home_search`}
                        aria-label={`${entry.title} — ${t('catalog.openGame')}`}
                      >
                        {poster ? (
                          <img src={poster} alt="" loading="lazy" decoding="async" />
                        ) : (
                          <span className="catalog-search-thumb-fallback" aria-hidden="true">
                            {entry.title.charAt(0)}
                          </span>
                        )}
                      </a>
                      <div className="catalog-search-card-body">
                        <a
                          className="catalog-search-card-title"
                          href={`${gamePath(gamePageHandle(entry), entry.slug)}?via=home_search`}
                        >
                          {entry.title}
                        </a>
                        <div className="catalog-search-card-meta">
                          <span>{localizeGenre(entry.genre, locale)}</span>
                          {isMobilePlayable(entry) ? (
                            <span className="catalog-search-mobile-tag">{t('catalog.mobileBadge')}</span>
                          ) : null}
                        </div>
                        {inputs ? <div className="catalog-search-card-inputs">{inputs}</div> : null}
                      </div>
                      <button
                        type="button"
                        className="primary-btn catalog-search-play"
                        onClick={() => onPlayGame(entry, 'home_search')}
                      >
                        <PixelIcon name="play" size={12} /> {t('catalog.play')}
                      </button>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="catalog-search-empty">
              <span>{t('catalog.search.empty', { query: trimmed })}</span>
              <a
                className="catalog-search-create-link"
                href={createPath()}
                onClick={(event) => {
                  if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onNavigate(createPath());
                }}
              >
                <PixelIcon name="sparkle" size={12} /> {t('catalog.search.emptyCreateCta')} &rarr;
              </a>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
