import { useMemo, useRef, useState, useEffect, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useCatalogData } from './useCatalogData.js';
import { NavHeader } from './NavHeader.js';
import { HomeCreatorSection } from './HomeCreatorSection.js';
import { BawidevBreach } from './BawidevBreach.js';
import { ArcadeCatalog } from './surfaces/catalog/ArcadeCatalog.js';
import { pickNextGames } from './surfaces/catalog/nextGames.js';
import { UnpublishedPlayView } from './UnpublishedPlayView.js';
import { CreatorQA } from './CreatorQA.js';
import { resolveCreateInitialPrompt } from './createInitialPrompt.js';
import { creatorPath, navUpTarget, playPath, reviewPath, studioPath } from './core/router.js';
import { RouteChunkBoundary } from './appRouteRecovery.js';
import { useAppNavigation } from './useAppNavigation.js';
import { useGameTheater } from './useGameTheater.js';
import { useUnlistedPlayEntry } from './useUnlistedPlayEntry.js';
import { StageOverlay } from './StageOverlay.js';
import { useSpecSubmissionFlow } from './useSpecSubmissionFlow.js';
import { StudioWelcomeView } from './surfaces/studio/StudioWelcomeView.js';
import { StudioConnectWizard } from './surfaces/studio/StudioConnectWizard.js';
import { StudioTransferProposalConfirm } from './surfaces/studio/StudioTransferProposalConfirm.js';
import type { PublicCreatorProfile } from './creatorProfileApi.js';
import { LegalPage } from './LegalPage.js';
import { ContactPage } from './ContactPage.js';
import { ConnectAgentsPage } from './ConnectAgentsPage.js';
import { CreatePage } from './CreatePage.js';
import { ProposalsPage } from './ProposalsPage.js';
import { CreatorProfilePage } from './CreatorProfilePage.js';
import { GamePage } from './GamePage.js';
import { GameDetailPage } from './GameDetailPage.js';
import { NotFoundPage } from './NotFoundPage.js';
import { FramedPlayInterstitial } from './FramedPlayInterstitial.js';
import { EmbeddedPlayView } from './EmbeddedPlayView.js';
import { PublicPlayView } from './PublicPlayView.js';
import { AppUpdateBanner } from './AppUpdateBanner.js';
import { InstallPrompt } from './InstallPrompt.js';
import { PullToRefresh } from './PullToRefresh.js';
import { SiteFooter } from './SiteFooter.js';
import { resolveDocumentTitle } from './pageTitle.js';
import { useDocumentTitle } from './useDocumentTitle.js';
import { useActiveBuildCount } from './activeBuilds.js';
import { getSavedSpecs, type SavedSpec } from './mySpecs.js';
import { getRecentPlays } from './recentPlays.js';
import { useAuth } from './AuthContext.js';
import { AuthModal } from './AuthModal.js';
import { StepUpHost } from './StepUpModal.js';
import { BottomCta } from './BottomCta.js';
import { ClosedBetaSplash } from './ClosedBetaSplash.js';
import { BetaInvitePage } from './BetaInvitePage.js';
import { AppLoadingScreen } from './AppLoadingScreen.js';
import { GamePageLoading } from './GamePageLoading.js';
import { ControllerView } from './surfaces/party/ControllerView.js';
import { navigateToOAuthReturn, parseOAuthReturnParam } from './oauthRedirect.js';
import type { CatalogEntry } from './catalog.js';
import type { PlayVia } from './visitTelemetry.js';

// Deferred: an anonymous player playing a published game never has to pay for the
// weight of the studio (and everything it drags in — the code
// editor), the review desk, or party's multiplayer client.
const CreatorStudioView = lazy(() =>
  import('./surfaces/studio/CreatorStudioView.js').then((m) => ({ default: m.CreatorStudioView })),
);
const ReviewDesk = lazy(() => import('./surfaces/review/ReviewDesk.js').then((m) => ({ default: m.ReviewDesk })));
const PartyPage = lazy(() => import('./surfaces/party/PartyPage.js').then((m) => ({ default: m.PartyPage })));
const STUDIO_VIEWS = new Set(['studio', 'studioWelcome', 'studioConnect', 'studioTransferPropose']);

export function App() {
  const { t } = useTranslation();
  const { user, loading: authLoading, privateBeta, publicPlaySlugs, showBetaWelcome, dismissBetaWelcome } = useAuth();
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Local storage saved specs
  const [savedSpecs, setSavedSpecs] = useState<SavedSpec[]>(() => getSavedSpecs());
  // Bumped after a new submission so in-progress cards in the Games gallery appear.
  const [myGamesRefreshKey, setMyGamesRefreshKey] = useState(0);
  const [recommendationsRefreshKey, setRecommendationsRefreshKey] = useState(0);
  // Set by Studio's retry-concept flow; scrolled once home renders it.
  const [pendingScrollTarget, setPendingScrollTarget] = useState<string | null>(null);
  const [retryPrompt, setRetryPrompt] = useState<string | null>(null);
  const [lastExitedGame, setLastExitedGame] = useState<CatalogEntry | null>(null);
  const partySeedRef = useRef<string | null>(null);
  // Consumed by the render above; gone before any second read reaches it.
  useEffect(() => {
    partySeedRef.current = null;
  });

  const {
    route,
    navigate,
    exitOverlay,
    handleCreateNav,
    handlePartyCreateNav,
    handlePartyNav,
    handleConnectNav,
    handleHomeAnchorNav,
  } = useAppNavigation({ partySeedRef, setPendingScrollTarget });

  const publicPlayAllowed = route.view === 'play' && publicPlaySlugs.includes(route.slug);
  const framedPlay = route.view === 'play' && window.parent !== window;
  const { catalogStatus, catalogError, catalogEntries, handleRetryCatalog, handlePullToRefresh } = useCatalogData({
    user,
    privateBeta,
    authLoading,
    publicPlayAllowed,
    routeView: route.view,
    setRecommendationsRefreshKey,
    setMyGamesRefreshKey,
  });
  const { unlistedLoading, playableEntries } = useUnlistedPlayEntry({
    slug: route.view === 'play' ? route.slug : null,
    catalogEntries,
    catalogStatus,
  });

  const {
    stageContent,
    partyError,
    handlePlayGame,
    handleExitCatalogTheater,
    handleExitPartyTheater,
    handlePlayTogether,
  } = useGameTheater({
    route,
    catalogEntries: playableEntries,
    catalogStatus,
    user,
    navigate,
    exitOverlay,
    setIsAuthModalOpen,
    setRecommendationsRefreshKey,
  });
  // Builds actually in flight, from the server — the header badge's source of truth.
  // Paused while a game is on screen because the player covers the header.
  const activeBuildCount = useActiveBuildCount(
    myGamesRefreshKey,
    !stageContent && !framedPlay && route.view !== 'embed',
  );

  const {
    submissionStatus,
    submissionError,
    pendingSpec,
    qaQuestions,
    qaBuilder,
    qaFormKey,
    latestAnswersRef,
    platformBuilderAvailability,
    setPlatformBuilderAvailability,
    handleSubmitSpec,
    handleQaComplete,
    handleQaCancel,
    handleQaAnswersChange,
    handleQaTitleChange,
    handleQaBuilderChange,
  } = useSpecSubmissionFlow({
    user,
    navigate,
    setIsAuthModalOpen,
    setSavedSpecs,
    setMyGamesRefreshKey,
    onCancelPrompt: (concept) => {
      setRetryPrompt(concept);
      setPendingScrollTarget('hero-prompt');
    },
  });

  // Unpublished `/play/<slug>` or `/embed/<slug>` title, reported once the document loads.
  const [unpublishedPlayTitle, setUnpublishedPlayTitle] = useState<string | null>(null);
  /** Display name for `/:handle` once the public profile loads. */
  const [creatorName, setCreatorName] = useState<string | null>(null);
  const [gameTitle, setGameTitle] = useState<string | null>(null);

  // Tab title follows the route (and any known game/submission/draft name). App is
  // the single writer — children report names upward rather than touching document.title.
  const documentTitle = useMemo(() => {
    const stageTitle = stageContent ? stageContent.game.title : null;
    const playTitle =
      route.view === 'play'
        ? (catalogEntries.find((game) => game.slug === route.slug)?.title ??
          unpublishedPlayTitle ??
          (stageContent?.type === 'catalog' && stageContent.game.slug === route.slug ? stageContent.game.title : null))
        : route.view === 'embed'
          ? unpublishedPlayTitle
          : null;
    // Matched on either address the URL can carry: a slug now, a capability token on
    // links minted before games had one.
    const studioTitle =
      STUDIO_VIEWS.has(route.view) && 'game' in route && route.game
        ? (savedSpecs.find((spec) => spec.token === route.game || spec.slug === route.game)?.title ?? null)
        : null;

    return resolveDocumentTitle(route, {
      copy: {
        home: t('pageTitle.home'),
        join: t('pageTitle.join'),
        invite: t('pageTitle.invite'),
        review: t('pageTitle.review'),
        studio: t('pageTitle.studio'),
        privacy: t('legal.privacy'),
        terms: t('legal.terms'),
        contact: t('pageTitle.contact'),
        connect: t('pageTitle.connect'),
        create: t('pageTitle.create'),
        party: t('pageTitle.party'),
        proposals: t('pageTitle.proposals'),
        notFound: t('pageTitle.notFound'),
        playNamed: t('pageTitle.playNamed'),
        studioNamed: t('pageTitle.studioNamed'),
        creatorNamed: t('pageTitle.creatorNamed'),
        gameNamed: t('pageTitle.gameNamed'),
      },
      playTitle,
      studioTitle,
      creatorName: route.view === 'creator' ? creatorName : null,
      gameTitle: route.view === 'game' ? gameTitle : null,
      // Only surface ephemeral theaters while still on home — `/play/<slug>` already
      // carries its own title via playTitle, and leaving home must restore the home title.
      stageTitle: route.view === 'home' ? stageTitle : null,
    });
  }, [route, stageContent, catalogEntries, savedSpecs, unpublishedPlayTitle, creatorName, gameTitle, t]);

  useDocumentTitle(documentTitle);

  const creatorRouteHandle = route.view === 'creator' ? route.handle : null;
  useEffect(() => {
    setCreatorName(null);
  }, [creatorRouteHandle]);

  const gameRouteSlug = route.view === 'game' ? route.slug : null;
  useEffect(() => {
    setGameTitle(null);
  }, [gameRouteSlug]);

  useEffect(() => {
    if (!pendingScrollTarget || route.view !== 'home') return;

    let attempts = 0;
    const timer = window.setInterval(() => {
      const element = document.getElementById(pendingScrollTarget);
      if (element) {
        element.scrollIntoView?.({ behavior: 'smooth' });
      }
      if (element || (attempts += 1) > 20) {
        window.clearInterval(timer);
        setPendingScrollTarget(null);
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [pendingScrollTarget, route.view]);

  // MCP OAuth: resume /oauth/authorize after sign-in.
  useEffect(() => {
    if (authLoading) return;
    const oauthReturn = parseOAuthReturnParam(window.location.search);
    if (!oauthReturn) return;
    if (!user) {
      setIsAuthModalOpen(true);
      return;
    }
    navigateToOAuthReturn(oauthReturn, window.location);
  }, [authLoading, user]);

  const playCatalogGame =
    route.view === 'play' ? (playableEntries.find((game) => game.slug === route.slug) ?? null) : null;
  const unpublishedPlayTheater =
    route.view === 'play' && catalogStatus === 'ready' && !playCatalogGame && !unlistedLoading;

  // Header Up chevron — Android-style parent path, never history.back().
  const headerUp = useMemo(() => {
    if (stageContent || unpublishedPlayTheater) return null;
    const target = navUpTarget(route);
    if (!target) return null;
    return { path: target.path, ariaLabel: t(`header.${target.labelKey}`) };
  }, [route, stageContent, unpublishedPlayTheater, t]);

  const navHeader = {
    activeBuildCount,
    onHome: () => navigate('/'),
    onStudio: () => navigate(studioPath()),
    onReview: () => navigate(reviewPath()),
    onCreate: handleCreateNav,
    onPlay: () => handleHomeAnchorNav('play-anchor'),
    onParty: handlePartyNav,
    onConnect: handleConnectNav,
    upTarget: headerUp,
    onUp: navigate,
  };

  const handlePlayCatalogGame = (game: CatalogEntry, via?: PlayVia) => {
    setLastExitedGame(null);
    handlePlayGame(game, via);
  };

  const handleExitCatalogWithLoop = () => {
    if (stageContent?.type === 'catalog') setLastExitedGame(stageContent.game);
    handleExitCatalogTheater();
  };

  const theaterNextGames = useMemo(
    () =>
      stageContent?.type === 'catalog' ? pickNextGames(stageContent.game, playableEntries, getRecentPlays(), 4) : [],
    [stageContent, playableEntries],
  );

  // Rendered from every branch that can open it, so a game-page Play covers the page.
  const stageOverlay = (
    <StageOverlay
      stageContent={stageContent}
      nextGames={theaterNextGames}
      onPlayNext={handlePlayCatalogGame}
      onExitCatalogTheater={handleExitCatalogWithLoop}
      onExitPartyTheater={handleExitPartyTheater}
      showBetaWelcome={Boolean(showBetaWelcome && user)}
      onDismissBetaWelcome={dismissBetaWelcome}
    />
  );

  // Controller route is anonymous by design (QR scan).
  if (route.view === 'join') {
    return <ControllerView code={route.code} token={route.token} />;
  }

  // Dedicated external-embed route: account-free, zero nav chrome.
  if (route.view === 'embed') {
    return <EmbeddedPlayView slug={route.slug} onTitle={setUnpublishedPlayTitle} />;
  }

  if (route.view === 'play' && framedPlay) {
    return <FramedPlayInterstitial slug={route.slug} />;
  }

  // Legal stays readable before sign-in (GDPR art. 13).
  if (route.view === 'legal') {
    return (
      <div className="app app--legal">
        <NavHeader {...navHeader} />
        <main className="content">
          <LegalPage doc={route.doc} onBack={() => navigate('/')} />
        </main>
        <SiteFooter />
      </div>
    );
  }

  // Open chrome: contact and /connect work without a session.
  if (route.view === 'contact' || route.view === 'connect') {
    return (
      <div className={route.view === 'contact' ? 'app app--contact' : 'app app--connect'}>
        <NavHeader {...navHeader} />
        <main className="content">
          {route.view === 'contact' ? (
            <ContactPage onBack={() => navigate('/')} />
          ) : (
            <ConnectAgentsPage onBack={() => navigate('/')} onStudio={() => navigate(studioPath())} />
          )}
        </main>
        <SiteFooter />
      </div>
    );
  }

  // Public creator profiles — same open-chrome posture as contact/legal.
  if (route.view === 'creator') {
    return (
      <div className="app app--creator">
        <NavHeader {...navHeader} />
        <main className="content">
          <CreatorProfilePage
            handle={route.handle}
            onBack={() => navigate('/')}
            onPlay={handlePlayGame}
            onNavigate={navigate}
            onProfileLoaded={(profile: PublicCreatorProfile) => {
              setCreatorName(profile.profileName);
              if (profile.handle !== route.handle) {
                navigate(creatorPath(profile.handle), { replace: true });
              }
            }}
          />
        </main>
        {/* Theater must mount here too: profile Play sets stageContent on this branch. */}
        {stageOverlay}
        {!stageContent && <SiteFooter />}
      </div>
    );
  }

  // Game pages require beta access; promotional games stay public here too.
  if (route.view === 'game' && !authLoading && (!privateBeta || user || publicPlaySlugs.includes(route.slug))) {
    return (
      <div className="app app--game">
        <NavHeader {...navHeader} />
        <main className="content">
          <GamePage
            key={route.slug}
            handle={route.handle}
            slug={route.slug}
            onNavigate={navigate}
            onPlay={handlePlayCatalogGame}
            onPlayTogether={handlePlayTogether}
            onCanonicalPath={(path) => navigate(path, { replace: true })}
            onGameLoaded={setGameTitle}
            pauseLandingUpdates={Boolean(stageContent || isAuthModalOpen)}
            catalogEntries={catalogEntries}
          />
        </main>
        {stageOverlay}
        {partyError && <p className="error party-error">{partyError}</p>}
        {!stageContent && <SiteFooter />}
        <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
        <StepUpHost />
      </div>
    );
  }

  // Signed-in proposer tracker.
  if (route.view === 'proposals') {
    return (
      <div className="app app--proposals">
        <NavHeader {...navHeader} />
        <main className="content">
          <ProposalsPage />
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (route.view === 'notFound') {
    return (
      <div className="app app--not-found">
        <NavHeader {...navHeader} />
        <main className="content">
          <NotFoundPage onHome={() => navigate('/')} />
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (authLoading) {
    return route.view === 'game' ? <GamePageLoading /> : <AppLoadingScreen />;
  }

  if (route.view === 'invite') {
    return user ? (
      <BetaInvitePage code={route.code} onContinue={() => navigate('/')} />
    ) : (
      <ClosedBetaSplash inviteCode={route.code} />
    );
  }

  // Closed beta: anonymous visitors see splash; allowlisted play stays open.
  if (publicPlayAllowed && route.view === 'play') {
    return <PublicPlayView slug={route.slug} onExit={exitOverlay} />;
  }

  if (privateBeta && !user) {
    if (route.view === 'play') {
      return <PublicPlayView slug={route.slug} onExit={exitOverlay} unauthorizedFallback={<ClosedBetaSplash />} />;
    }
    return <ClosedBetaSplash />;
  }

  // /play cold visit: hold mascot until catalog answers.
  if (route.view === 'play' && (catalogStatus === 'loading' || unlistedLoading)) {
    return <AppLoadingScreen onExit={exitOverlay} />;
  }

  // Unpublished /play: loading is a full-viewport overlay; error keeps chrome.
  if (unpublishedPlayTheater) {
    return (
      <div className="app app--unpublished-play">
        <NavHeader {...navHeader} />
        <main className="content">
          <UnpublishedPlayView slug={route.slug} onExit={exitOverlay} onTitle={setUnpublishedPlayTitle} />
        </main>
        <SiteFooter />
      </div>
    );
  }

  // Bridge catalog-ready → auto-open so GameDetailPage does not flash first.
  // Close leaves `/play` for the canonical page, so no dismiss-ref is needed.
  if (route.view === 'play' && catalogStatus === 'ready' && playCatalogGame && !stageContent) {
    return <AppLoadingScreen onExit={exitOverlay} />;
  }

  return (
    <div className="app">
      <NavHeader
        {...navHeader}
        isOnCreate={route.view === 'create'}
        isOnParty={route.view === 'party'}
        isOnStudio={STUDIO_VIEWS.has(route.view)}
      />

      {/* Standalone PWA has no browser pull-to-refresh; this restores it on home only,
          and stays inert while a game covers the viewport (player-open). */}
      <PullToRefresh enabled={route.view === 'home' && !stageContent} onRefresh={handlePullToRefresh} />

      <main className="content">
        <RouteChunkBoundary
          fallback={
            <div className="content-load-error">
              <p>{t('app.surfaceLoadFailed')}</p>
              <button type="button" className="secondary-btn" onClick={() => window.location.reload()}>
                {t('app.reload')}
              </button>
            </div>
          }
        >
          <Suspense fallback={<p className="content-loading">{t('app.loadingSurface')}</p>}>
            {route.view === 'review' ? (
              <ReviewDesk />
            ) : route.view === 'studioTransferPropose' ? (
              <StudioTransferProposalConfirm slug={route.game} proposalId={route.proposalId} onOpenStudio={navigate} />
            ) : route.view === 'studioWelcome' ? (
              <StudioWelcomeView game={route.game} onOpenStudio={navigate} />
            ) : route.view === 'studioConnect' ? (
              <StudioConnectWizard game={route.game} onOpenStudio={navigate} />
            ) : route.view === 'studio' ? (
              <CreatorStudioView
                selectedGame={route.game}
                selectedTab={route.tab}
                selectedManageTab={route.manageTab}
                selectedPosture={route.posture}
                catalogEntries={catalogEntries}
                onNavigate={navigate}
                onPlay={(slug) => navigate(playPath(slug))}
                onRetryConcept={(concept) => {
                  setRetryPrompt(concept);
                  setPendingScrollTarget('hero-prompt');
                }}
              />
            ) : (
              <>
                {route.view === 'play' ? (
                  !stageContent && (
                    <GameDetailPage
                      game={playCatalogGame}
                      state={catalogStatus}
                      onPlay={handlePlayGame}
                      onPlayTogether={handlePlayTogether}
                      onRetry={handleRetryCatalog}
                    />
                  )
                ) : route.view === 'create' ? (
                  <CreatePage
                    // Remount when a retry loads a new idea, so the prompt box picks it up.
                    retryKey={retryPrompt ?? 'blank'}
                    initialPrompt={resolveCreateInitialPrompt(partySeedRef.current, retryPrompt)}
                    catalogEntries={catalogEntries}
                    onPlayGame={handlePlayGame}
                    submissionStatus={submissionStatus}
                    submissionError={submissionError}
                    onSubmitSpec={(concept, refImgs) => void handleSubmitSpec(concept, undefined, refImgs)}
                    onPlatformBuilderAvailability={setPlatformBuilderAvailability}
                    onNavigate={navigate}
                  />
                ) : route.view === 'party' ? (
                  <PartyPage
                    catalogStatus={catalogStatus}
                    catalogError={catalogError}
                    catalogEntries={catalogEntries}
                    onPlayGame={handlePlayCatalogGame}
                    onPlayTogether={(game, via) => void handlePlayTogether(game, via)}
                    onRetryCatalog={handleRetryCatalog}
                    onCreateCustom={handlePartyCreateNav}
                    partyError={partyError}
                  />
                ) : (
                  <BawidevBreach onOpen={navigate} paused={Boolean(stageContent || pendingSpec || isAuthModalOpen)} />
                )}

                {/* Gated on the pending spec, same as before /create existed; portals itself. */}
                {route.view !== 'play' && pendingSpec && (
                  <CreatorQA
                    key={qaFormKey}
                    questions={qaQuestions}
                    initialConcept={pendingSpec.concept}
                    initialTitle={pendingSpec.title}
                    onSubmitWithConcept={handleQaComplete}
                    onTitleChange={handleQaTitleChange}
                    onCancel={handleQaCancel}
                    submitting={submissionStatus === 'loading' || submissionStatus === 'refining'}
                    error={submissionError}
                    initialAnswers={latestAnswersRef.current}
                    onAnswersChange={handleQaAnswersChange}
                    initialBuilder={qaBuilder}
                    onBuilderChange={handleQaBuilderChange}
                    platformUnavailable={
                      platformBuilderAvailability?.available === false ? platformBuilderAvailability.reason : undefined
                    }
                  />
                )}

                {stageOverlay}

                {partyError && route.view !== 'party' && <p className="error party-error">{partyError}</p>}

                {route.view === 'home' && (
                  <ArcadeCatalog
                    catalogStatus={catalogStatus}
                    catalogError={catalogError}
                    catalogEntries={catalogEntries}
                    onPlayGame={handlePlayCatalogGame}
                    onPlayTogether={(game, via) => void handlePlayTogether(game, via)}
                    onRetryCatalog={handleRetryCatalog}
                    recommendationsRefreshKey={recommendationsRefreshKey}
                    creatorGamesRefreshKey={myGamesRefreshKey}
                    activeBuildCount={activeBuildCount}
                    lastExitedGame={lastExitedGame}
                    onDismissPostPlay={() => setLastExitedGame(null)}
                    onNavigate={navigate}
                  />
                )}

                {route.view === 'home' && (catalogStatus === 'ready' || retryPrompt !== null) && (
                  <HomeCreatorSection
                    retryKey={retryPrompt ?? 'blank'}
                    initialPrompt={retryPrompt ?? ''}
                    catalogEntries={catalogEntries}
                    onPlayGame={handlePlayCatalogGame}
                    submissionStatus={submissionStatus}
                    submissionError={submissionError}
                    onSubmitSpec={(concept, referenceImages) =>
                      void handleSubmitSpec(concept, undefined, referenceImages)
                    }
                    onPlatformBuilderAvailability={setPlatformBuilderAvailability}
                    onNavigate={navigate}
                  />
                )}
                {route.view === 'create' && catalogStatus === 'ready' && <BottomCta />}
              </>
            )}
          </Suspense>
        </RouteChunkBoundary>
      </main>

      {/* Hidden while a game is on stage: the player is a full-viewport fixed overlay,
          and a footer scrolling underneath it is chrome nobody can reach anyway. */}
      {!stageContent && <SiteFooter />}

      {/* Bottom bars stay off theaters, join, and the splash. */}
      {!stageContent && <InstallPrompt />}
      {!stageContent && <AppUpdateBanner />}

      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
      <StepUpHost />
    </div>
  );
}
