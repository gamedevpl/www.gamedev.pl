import React from 'react';
import ReactDOM from 'react-dom/client';
import { BootGate } from './BootGate.js';
import { AuthProvider } from './AuthContext.js';
import { SiteAssistant } from './SiteAssistant.js';
import { StepUpGate } from './StepUpGate.js';
import { platform } from './platform/index.js';
import { watchShellUpdates } from './shellUpdate.js';
import { watchChunkRecovery } from './chunkRecovery.js';
import { startVisitTracking } from './visitTelemetry.js';
import { PageLoadError } from './PageLoadError.js';
import { hasLocaleText, i18nReady } from './i18n/index.js';
import './core/styles/tokens.css';
import './styles.css';

// Locale imports can fail before React mounts the route boundary.
watchChunkRecovery();

// Record arrivals before rendering chooses a route.
startVisitTracking();

// Capture browser lifecycle events before React mounts their UI.
platform.install.watch();
platform.install.recordVisit();
watchShellUpdates();

// An async IIFE rather than a top-level await: the build targets Safari 14 / Chrome 87,
// which predate top-level await in a module. Waits for the active locale's own
// translations — and only that locale's — to be loaded, the same guarantee the old
// both-locales-bundled i18n import gave for free.
void (async () => {
  await i18nReady;

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {hasLocaleText() ? (
        <AuthProvider>
          <StepUpGate>
            <BootGate />
            <SiteAssistant />
          </StepUpGate>
        </AuthProvider>
      ) : (
        <PageLoadError />
      )}
    </React.StrictMode>,
  );

  // Clears the index.html boot watchdog — done only now, after i18nReady has settled
  // and React is about to replace #root, not before awaiting it. A locale request can
  // stall rather than reject (the service worker's network-only fetch for a deferred
  // chunk opens a connection that never completes), and clearing this any earlier would
  // disarm the watchdog's own auto-reload/stuck-screen recovery for exactly the window
  // where render() still hasn't happened.
  const booted = (window as Window & { __gamedevBooted?: () => void }).__gamedevBooted;
  if (typeof booted === 'function') booted();
})();
