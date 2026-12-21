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
import { gameLandingPreviewSrc, gameLandingSrc } from './landingMessage.js';
import { PixelIcon } from './PixelIcon.js';
import { ShareGameButton } from './ShareGameButton.js';
import { creatorPath, GAMES_PATH_SEGMENT, gamePath, playPath, studioPath } from './core/router.js';
import { isPlayVia, type PlayVia } from './visitTelemetry.js';
import { LiveLink } from './SpectatorLink.js';
import { VoteWidget } from './VoteWidget.js';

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
}: {
  handle: string;
  slug: string;
  onNavigate: (path: string) => void;
  pauseLandingUpdates?: boolean;
  onCanonicalPath?: (path: string) => void;
  onGameLoaded?: (title: string) => void;
  onPlay?: (game: CatalogEntry, via?: PlayVia) => void;
  onPlayTogether?: (game: CatalogEntry, via?: PlayVia) => void;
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
  const isOwner = Boolean(user?.handle && ownerHandle && user.handle.toLowerCase() === ownerHandle.toLowerCase());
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

  const defaultPage = (
    <article className="game-page">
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
          {entry.genre ? <span className="game-page-genre">{entry.genre}</span> : null}
        </nav>
        <h1>{entry.title}</h1>
        {description ? <p className="game-page-description">{description}</p> : null}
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
        {entry.links?.source ? (
          <p className="game-page-videos">
            <PixelIcon name="code" size={12} />{' '}
            <a href={entry.links.source} target="_blank" rel="noreferrer noopener">
              {t('gamePage.source')}
            </a>
          </p>
        ) : null}
        <div className="game-page-actions" role="group" aria-label={t('gamePage.actions')}>
          <button type="button" className="primary-btn" onClick={play}>
            <PixelIcon name="play" size={13} /> {t('gamePage.play')}
          </button>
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
      </header>

      <button
        type="button"
        className="game-page-preview"
        onClick={play}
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

      {screenshots.length > 1 ? (
        <section className="game-page-screenshots" aria-labelledby="game-page-screenshots-title">
          <h2 id="game-page-screenshots-title">{t('gamePage.screenshots')}</h2>
          <div className="game-page-screenshot-grid">
            {screenshots.map((candidate, index) => (
              <button
                key={candidate.file}
                type="button"
                className={`game-page-screenshot${candidate.file === screenshot?.file ? ' is-selected' : ''}`}
                onClick={() => setSelectedScreenshotFile(candidate.file)}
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

      {entry.controls.trim() ? (
        <section className="game-page-controls" aria-labelledby="game-page-controls-title">
          <h2 id="game-page-controls-title">{t('player.howToPlay')}</h2>
          <p>{entry.controls}</p>
        </section>
      ) : null}

      {publisher ? (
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
