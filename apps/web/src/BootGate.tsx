import { lazy, Suspense, useEffect, useState } from 'react';
import { AppLoadingScreen } from './AppLoadingScreen.js';
import { GamePageLoading } from './GamePageLoading.js';
import { RouteChunkBoundary, readLocationRoute } from './appRouteRecovery.js';
import { useAuth } from './AuthContext.js';
import { ClosedBetaSplash } from './ClosedBetaSplash.js';
import { PageLoadError } from './PageLoadError.js';
import { APP_CHUNK_TIMEOUT_MS, withChunkTimeout } from './chunkTimeout.js';
import { registerServiceWorker } from './registerServiceWorker.js';

// App pulls in every surface; a walled visitor needs none.
const Watch = import.meta.env.MODE === 'spectator' ? lazy(() => import('./Spectator.js')) : null;
const App = lazy(() =>
  withChunkTimeout(import('./App.js'), APP_CHUNK_TIMEOUT_MS).then((module) => {
    // Not after a failure: the precache would load a struggling connection further.
    registerServiceWorker();
    return { default: module.App };
  }),
);

// Only these two can end in the splash.
function needsSession(view: string): boolean {
  return view === 'home' || view === 'invite';
}

// Decides splash-or-app before the import, not after.
export function BootGate() {
  const { user, loading, privateBeta } = useAuth();
  // Canonicalises first, as App does: /gamedevpl is home.
  const [route, setRoute] = useState(readLocationRoute);
  useEffect(() => {
    const update = () => setRoute(readLocationRoute());
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    update();
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
    };
  }, []);

  const watch = Watch && /^\/watch\/knights\/([a-f0-9-]{36})\/?$/.exec(window.location.pathname);
  const walled = !watch && needsSession(route.view) && !loading && privateBeta && !user;
  useEffect(() => {
    // The splash never loads App, whose arrival registers it otherwise.
    if (walled) registerServiceWorker();
  }, [walled]);
  if (!watch && needsSession(route.view)) {
    if (loading) return <AppLoadingScreen />;
    if (walled) {
      if (route.view === 'home') return <ClosedBetaSplash />;
      if (route.view === 'invite') return <ClosedBetaSplash inviteCode={route.code} />;
    }
  }

  return (
    <RouteChunkBoundary fallback={<PageLoadError />}>
      <Suspense fallback={route.view === 'game' ? <GamePageLoading /> : <AppLoadingScreen />}>
        {Watch && watch ? <Watch key={watch[1]} id={watch[1]} /> : <App />}
      </Suspense>
    </RouteChunkBoundary>
  );
}
