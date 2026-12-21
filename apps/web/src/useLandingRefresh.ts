import { useLayoutEffect, useRef } from 'react';
import { fetchGamePage, type GamePage } from './gamePageApi.js';
import { hasServiceWorkerSupport } from './serviceWorkerSupport.js';
import { clearPendingShellUpdate, SHELL_UPDATED_EVENT } from './shellUpdate.js';

const CHECK_INTERVAL = 60_000;
const RELOAD_KEY = 'gamedev_landing_reloaded';

interface Options {
  slug: string;
  paused: boolean;
  onRefresh: (page: GamePage) => void;
}

// Compare against the worker that would serve the reload.
export function watchLandingShell(reload: () => void) {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  if (!script || !hasServiceWorkerSupport()) return;
  const entry = new URL(script.src).pathname;
  const workers = navigator.serviceWorker;

  const check = () => {
    if (document.hidden) return;
    try {
      workers.controller?.postMessage({ type: 'check-landing-shell', entry });
    } catch {
      // A redundant controller will be replaced on controllerchange.
    }
  };
  const receive = (event: MessageEvent) => {
    const data = event.data;
    if (!workers.controller || event.source !== workers.controller || data?.type !== 'landing-shell' || document.hidden)
      return;
    if (data.current === true) {
      clearPendingShellUpdate();
      return;
    }
    if (data.current !== false || !data.revision) return;
    // The CDN and worker can briefly disagree during rollout. Never loop.
    try {
      const pair = entry + ':' + data.revision;
      if (sessionStorage.getItem(RELOAD_KEY) === pair) return;
      sessionStorage.setItem(RELOAD_KEY, pair);
    } catch {
      return;
    }
    clearPendingShellUpdate();
    reload();
  };
  workers.addEventListener('message', receive);
  workers.addEventListener('controllerchange', check);
  window.addEventListener(SHELL_UPDATED_EVENT, check);
  check();
  return {
    check,
    dispose() {
      workers.removeEventListener('message', receive);
      workers.removeEventListener('controllerchange', check);
      window.removeEventListener(SHELL_UPDATED_EVENT, check);
    },
  };
}

export function useLandingRefresh({ slug, paused, onRefresh }: Options) {
  const resume = useRef(false);
  useLayoutEffect(() => {
    if (paused) {
      resume.current = true;
      return;
    }
    let pending: AbortController | undefined;
    let disposed = false;
    const shell = watchLandingShell(() => window.location.reload());
    function checkPage() {
      if (document.hidden || !navigator.onLine || pending) return;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), 15_000);
      void fetchGamePage(slug, request.signal)
        .then((page) => {
          if (!disposed && !document.hidden && !request.signal.aborted) onRefresh(page);
        })
        .catch(() => {
          // Keep the working landing and retry later.
        })
        .finally(() => {
          window.clearTimeout(timeout);
          pending = undefined;
        });
    }
    const foreground = () => {
      shell?.check();
      checkPage();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) foreground();
    };
    if (resume.current) checkPage();
    resume.current = false;
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('focus', foreground);
    window.addEventListener('pageshow', restored);
    window.addEventListener('online', foreground);
    const timer = window.setInterval(() => {
      if (document.hidden || !navigator.onLine) return;
      if (shell)
        void navigator.serviceWorker
          .getRegistration('/sw.js')
          .then((r) => r?.update())
          .catch(() => {});
      checkPage();
    }, CHECK_INTERVAL);
    return () => {
      disposed = true;
      pending?.abort();
      shell?.dispose();
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('focus', foreground);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('online', foreground);
      window.clearInterval(timer);
    };
  }, [slug, paused, onRefresh]);
}
