import { landingMetrics } from './landingMetrics.js';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { GamePageLoading } from './GamePageLoading.js';
import { AuthModal } from './AuthModal.js';
import { catalogMediaUrl, gamePageHandle, type CatalogEntry } from './catalog.js';
import { fetchGamePage, type GamePage as GamePageData } from './gamePageApi.js';
import { pickGamePageDescription } from './gamePageDescription.js';
import { gameSocialLinks } from './gameVideos.js';
import { EmbedCodeButton } from './EmbedCodeButton.js';
import { GameLanding } from './GameLanding.js';
import { GamePageLinksRow, GamePageMediaStage, GamePagePublisherSection } from './GamePageMediaStage.js';
import { gameLandingPreviewSrc, gameLandingSrc } from './landingMessage.js';
import { PixelIcon } from './PixelIcon.js';
import { ShareGameButton } from './ShareGameButton.js';
import { creatorPath, GAMES_PATH_SEGMENT, gamePath, playPath, studioPath } from './core/router.js';
import { isPlayVia, type PlayVia } from './visitTelemetry.js';
import { LiveLink } from './SpectatorLink.js';
import { Mascot } from './Mascot.js';
import { CatalogRail } from './surfaces/catalog/CatalogRail.js';
import { inferInputModes, isMobilePlayable } from './surfaces/catalog/catalogCardMeta.js';
import { localizeGenre } from './surfaces/catalog/catalogGenreLocale.js';
import { pickNextGames } from './surfaces/catalog/nextGames.js';
import { VoteWidget } from './VoteWidget.js';
import './game-page-ac.css';

type LoadState = 'loading' | 'ready' | 'missing' | 'error';

/** Prefer a gameplay moment over an opening/title capture. */
function previewScreenshot(game: CatalogEntry) {
  const screenshots = game.media?.screenshots ?? [];
  return screenshots.find((shot) => shot.name !== 'opening') ?? screenshots[0] ?? null;
}

/**
 * Canonical public game page at `/:handle/:slug`.
 *
 * Landing page, not a player or agent workspace. Visitors get Play into
 * the sandboxed theater; the owning creator also gets Open in Studio.
 * Old tab URLs land here — those surfaces had no reliable public data.
 */
export function GamePage({
  handle,
  slug,
  onNavigate,
  onCanonicalPath,
  pauseLandingUpdates = false,
  onGameLoaded,
  onPlay,
  onPlayTogether,
  catalogEntries = [],
}: {
  handle: string;
  slug: string;
  onNavigate: (path: string) => void;
  pauseLandingUpdates?: boolean;
  onCanonicalPath?: (path: string) => void;
  onGameLoaded?: (title: string) => void;
  onPlay?: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether?: (game: CatalogEntry, via?: PlayVia) => void;
  catalogEntries?: CatalogEntry[];
}) {
  const { t, i18n } = useTranslation();
  const { user, privateBeta, publicPlaySlugs } = useAuth();
  // Only the image link needs this; buttons don't navigate away.
  const [arrivalVia] = useState(() => {
    const raw = new URLSearchParams(window.location.search).get('via');
    return isPlayVia(raw) ? raw : undefined;
  });
  const [metrics, setMetrics] = useState<ReturnType<typeof landingMetrics>>();
  const [page, setPage] = useState<GamePageData | null>(null);
  const refreshLanding = useCallback((next: GamePageData) => {
    setPage((current) =>
      current?.entry.slug === next.entry.slug && JSON.stringify(current.landing) !== JSON.stringify(next.landing)
        ? next
        : current,
    );
  }, []);
  const [state, setState] = useState<LoadState>('loading');
  const [authOpen, setAuthOpen] = useState(false);
  const [selectedScreenshotFile, setSelectedScreenshotFile] = useState<string | null>(null);
  // `?landing=preview[&version=…]`: a member sees a build's landing here first.
  const [previewVersion] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    return query.get('landing') === 'preview' ? (query.get('version') ?? 'latest') : null;
  });

  const playGated = privateBeta && !user;
  // Promotional games play anonymously via the public permalink.
  const promotional = playGated && publicPlaySlugs.includes(slug);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    setPage(null);
    setSelectedScreenshotFile(null);
    void fetchGamePage(slug)
      .then((loaded) => {
        if (cancelled) return;
        setMetrics(loaded.landingTicket ? landingMetrics(slug, loaded.landingTicket) : undefined);
        setPage(loaded);
        setState('ready');
      })
      .catch((err: { code?: string }) => {
        if (cancelled) return;
        setState(err.code === 'not_found' ? 'missing' : 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!page) return;
    onGameLoaded?.(page.entry.title);
  }, [page, onGameLoaded]);

  // A game with a landing lives at `/games/<slug>`, whoever owns it.
  const canonicalHandle = page ? (page.landing ? GAMES_PATH_SEGMENT : (page.entry.creatorHandle ?? null)) : null;
  useEffect(() => {
    if (state !== 'ready' || !page || !canonicalHandle) return;
    if (canonicalHandle.toLowerCase() !== handle.toLowerCase()) {
      // Preserve preview parameters and the hash when correcting the handle.
      onCanonicalPath?.(`${gamePath(canonicalHandle, slug)}${window.location.search}${window.location.hash}`);
    }
  }, [state, page, canonicalHandle, handle, slug, onCanonicalPath]);

  if (state === 'loading') {
    return <GamePageLoading />;
  }
  if (state === 'missing') {
    return (
      <div className="game-page-state">
        <p>{t('gamePage.missing')}</p>
        <p>
          <a href={playPath(slug)} onClick={intercept(() => onNavigate(playPath(slug)))}>
            {t('gamePage.missingPlayLink')}
          </a>
        </p>
      </div>
    );
  }
  if (state === 'error' || !page) {
    return <p className="game-page-state game-page-error">{t('gamePage.error')}</p>;
  }

  const { entry, creator, platformAuthored, publisher } = page;
  const screenshots = entry.media?.screenshots ?? [];
  const primaryScreenshot = previewScreenshot(entry);
  const screenshot = screenshots.find((candidate) => candidate.file === selectedScreenshotFile) ?? primaryScreenshot;
  const authorPath = creator ? creatorPath(creator.handle) : null;
  const authorLabel = platformAuthored
    ? t('catalog.platformAuthor')
    : creator?.profileName?.trim() || creator?.handle || t('catalog.platformAuthor');
  const shareHandle = creator?.handle ?? gamePageHandle(entry);
  const ownerHandle = creator?.handle ?? entry.creatorHandle ?? null;
  // Owners get the Studio link, and Studio cannot open a standalone release.
  const isOwner = Boolean(
    !entry.standalone && user?.handle && ownerHandle && user.handle.toLowerCase() === ownerHandle.toLowerCase(),
  );
  const studioHref = studioPath(slug);
  const social = gameSocialLinks(slug, entry.links, 'game_page');
  const description = pickGamePageDescription(page, i18n.resolvedLanguage ?? i18n.language);

  const play = () => {
    if (promotional) {
      onNavigate(playPath(slug));
      return;
    }
    if (playGated) {
      setAuthOpen(true);
      return;
    }
    onPlay?.(entry, arrivalVia);
    if (!onPlay) onNavigate(playPath(slug));
  };

  const playTogether = () => onPlayTogether?.(entry, arrivalVia);
  const similarGames = catalogEntries.length > 1 ? pickNextGames(entry, catalogEntries, [], 6) : [];
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const genreLabel = entry.genre ? localizeGenre(entry.genre, locale) : '';
  const inputLabel = inferInputModes(entry)
    .map((mode) => t(`catalog.input.${mode}`))
    .join(' · ');
  const mobilePlayable = isMobilePlayable(entry);
  const ambientUrl = screenshot ? catalogMediaUrl(slug, screenshot.file, 640) : null;

  const defaultPage = (
    <article className="game-page">
      <div className="game-page-stage-wrap">
        {ambientUrl ? <img className="game-page-ambient" src={ambientUrl} alt="" aria-hidden="true" /> : null}
        <div className="game-page-split">
          <GamePageMediaStage
            slug={slug}
            entry={entry}
            genreLabel={genreLabel}
            screenshot={screenshot}
            screenshots={screenshots}
            onPlay={play}
            onSelectScreenshot={setSelectedScreenshotFile}
          />

          <div className="game-page-dock-shell">
            <span className="game-page-dock-mascot" aria-hidden="true">
              <span className="game-page-dock-bang">!</span>
              <Mascot emotion="happy" size={44} />
            </span>

            <div className="game-page-dock">
              <header className="game-page-header">
                <nav className="game-page-breadcrumb" aria-label={t('gamePage.breadcrumbAria')}>
                  {authorPath ? (
                    <a href={authorPath} onClick={intercept(() => onNavigate(authorPath))}>
                      {authorLabel}
                    </a>
                  ) : (
                    <a href="/" onClick={intercept(() => onNavigate('/'))}>
                      {authorLabel}
                    </a>
                  )}
                  <span aria-hidden="true"> / </span>
                  <span className="game-page-breadcrumb-slug">{slug}</span>
                  {genreLabel ? <span className="game-page-genre">{genreLabel}</span> : null}
                </nav>

                <h1>{entry.title}</h1>
                {description ? <p className="game-page-description">{description}</p> : null}

                <div className="game-page-facts">
                  {inputLabel ? (
                    <span className="game-page-fact">
                      <PixelIcon name="gamepad" size={11} /> {inputLabel}
                    </span>
                  ) : null}
                  {mobilePlayable ? (
                    <span className="game-page-fact is-accent">
                      <PixelIcon name="phone" size={11} /> {t('catalog.mobileBadge')}
                    </span>
                  ) : null}
                  {entry.multiplayer ? (
                    <span className="game-page-fact is-accent">
                      <PixelIcon name="phone" size={11} />{' '}
                      {t('party.playersBadge', { max: entry.multiplayer.maxPlayers })}
                    </span>
                  ) : null}
                </div>

                <span className="game-page-jump-note" aria-hidden="true">
                  <svg viewBox="0 0 36 22" width="28" height="18" fill="none">
                    <path d="M32 3 C 24 4, 15 9, 8 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    <path
                      d="M6 11 L 7 19 L 15 16"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{t('gamePage.jumpInNote')}</span>
                </span>

                <div className="game-page-actions" role="group" aria-label={t('gamePage.actions')}>
                  <button type="button" className="primary-btn" onClick={play}>
                    <PixelIcon name="play" size={15} /> {t('gamePage.play')}
                  </button>
                  <p className="game-page-promise">
                    <PixelIcon name="bolt" size={11} /> {t('catalog.noInstallNoSignUp')}
                  </p>
                  {import.meta.env.MODE === 'spectator' && slug === 'knights' && <LiveLink />}
                  {entry.multiplayer ? (
                    <button type="button" className="secondary-btn party-btn" onClick={playTogether}>
                      <PixelIcon name="phone" size={13} /> {t('party.playTogether')}
                    </button>
                  ) : null}
                  <VoteWidget slug={slug} />
                  {isOwner ? (
                    <a
                      className="secondary-btn game-page-studio"
                      href={studioHref}
                      onClick={intercept(() => onNavigate(studioHref))}
                    >
                      <PixelIcon name="wrench" size={13} /> {t('gamePage.openStudio')}
                    </a>
                  ) : null}
                  <ShareGameButton slug={slug} title={entry.title} path={gamePath(shareHandle, slug)} />
                  <EmbedCodeButton slug={slug} title={entry.title} />
                </div>

                <GamePageLinksRow social={social} source={entry.links?.source} />
              </header>

              {entry.controls.trim() ? (
                <section className="game-page-controls" aria-labelledby="game-page-controls-title">
                  <h2 id="game-page-controls-title">{t('gamePage.controlsLabel')}</h2>
                  <p>{entry.controls}</p>
                </section>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {publisher ? <GamePagePublisherSection publisher={publisher} /> : null}

      {similarGames.length > 0 && onPlay ? (
        <section className="game-page-more">
          <CatalogRail
            heading={t('catalog.moreLikeThis')}
            entries={similarGames}
            via="game_page_similar"
            onPlayGame={onPlay}
            onPlayTogether={onPlayTogether}
          />
        </section>
      ) : null}
    </article>
  );

  const language = i18n.resolvedLanguage ?? i18n.language;
  // The preview API checks membership. A denied preview falls back to the default page.
  const preview = Boolean(user) && previewVersion !== null;
  const landingSrc = preview
    ? gameLandingPreviewSrc(slug, previewVersion, language)
    : page.landing
      ? gameLandingSrc(slug, page.landing.version, language)
      : null;

  return (
    <>
      {landingSrc ? (
        <GameLanding
          key={JSON.stringify([
            landingSrc,
            page.landing?.storeUrls,
            page.landing?.wishlistUrls,
            page.landing?.markets,
            user?.uid,
          ])}
          signedIn={Boolean(user)}
          refreshPaused={pauseLandingUpdates || authOpen}
          onRefresh={refreshLanding}
          slug={slug}
          title={entry.title}
          src={landingSrc}
          markets={page.landing?.markets}
          awaitingRelease={preview ? undefined : page.landing?.awaitingRelease}
          wishlistUrls={preview ? undefined : page.landing?.wishlistUrls}
          storeUrls={preview ? undefined : page.landing?.storeUrls}
          favicon={preview ? undefined : page.landing?.favicon}
          studioHref={isOwner ? studioHref : null}
          preview={preview}
          metrics={preview ? undefined : metrics}
          fallback={defaultPage}
          onPlay={play}
          onPlayTogether={entry.multiplayer ? playTogether : null}
          onNavigate={onNavigate}
        />
      ) : (
        defaultPage
      )}
      <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}

function intercept(action: () => void) {
  return (event: { preventDefault: () => void }) => {
    event.preventDefault();
    action();
  };
}
