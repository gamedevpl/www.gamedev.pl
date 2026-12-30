import { NAVIGATE_EVENT } from './core/router.js';

const RELOAD_KEY = 'gamedev_chunk_reload';
const NAVIGATION_EVENTS = [NAVIGATE_EVENT, 'popstate', 'hashchange', 'pagehide'];
const CHUNK_ERROR =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i;

type Recovery = { controller: AbortController; href: string };

async function reloadFreshShell(build: string, { controller, href }: Recovery): Promise<void> {
  const isCurrent = () => !controller.signal.aborted && window.location.href === href;
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  let stale: boolean;
  try {
    const response = await fetch('/', { cache: 'reload', signal: controller.signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return;
    const html = await response.text();
    if (!isCurrent()) return;
    stale = !html.includes(new URL(build).pathname);
  } catch {
    return;
  } finally {
    window.clearTimeout(timeout);
  }
  try {
    if (stale && 'caches' in window) {
      const names = await window.caches.keys();
      if (!isCurrent()) return;
      await Promise.all(
        names
          .filter((name) => name.startsWith('gamedevpl-shell-'))
          .map(async (name) => {
            const cache = await window.caches.open(name);
            if (isCurrent()) await cache.delete('/index.html');
          }),
      );
    }
  } catch {
    // Cache Storage can be blocked even when service workers are available.
  }
  if (isCurrent()) window.location.reload();
}

export function watchChunkRecovery(build = import.meta.url): () => void {
  const guardKey = `${RELOAD_KEY}:${build}`;
  let pending: Recovery | undefined;
  const cancel = () => {
    if (!pending) return;
    pending.controller.abort();
    pending = undefined;
    // Leaving before the reload shouldn't use up the tab's one attempt.
    try {
      window.sessionStorage.removeItem(guardKey);
    } catch {
      // Storage may have become unavailable.
    }
  };
  const onPreloadError = (event: Event) => {
    const error: unknown = (event as Event & { payload?: unknown }).payload;
    if (!(error instanceof Error) || !CHUNK_ERROR.test(error.message) || !navigator.onLine) return;
    try {
      // Persist before reloading; blocked storage must never create a reload loop.
      if (window.sessionStorage.getItem(guardKey)) return;
      window.sessionStorage.setItem(guardKey, '1');
    } catch {
      return;
    }
    const recovery = { controller: new AbortController(), href: window.location.href };
    pending = recovery;
    void reloadFreshShell(build, recovery).finally(() => {
      if (pending !== recovery) return;
      // Some replaceState calls change the URL without an event.
      if (window.location.href !== recovery.href) cancel();
      else pending = undefined;
    });
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  for (const event of NAVIGATION_EVENTS) window.addEventListener(event, cancel);
  return () => {
    cancel();
    window.removeEventListener('vite:preloadError', onPreloadError);
    for (const event of NAVIGATION_EVENTS) window.removeEventListener(event, cancel);
  };
}
