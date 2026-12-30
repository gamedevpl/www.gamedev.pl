const RELOAD_KEY = 'gamedev_chunk_reload';
const CHUNK_ERROR =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|app chunk timed out/i;
const ATTEMPT_DELAYS_MS = [0, 1500, 4000];
// Older attempts belong to a failure that has passed.
const ATTEMPT_WINDOW_MS = 60_000;

let currentBuild: string | undefined;
let recovering = false;
let attemptLimit = 0;
const listeners = new Set<() => void>();

export const isRecovering = (): boolean => recovering;

export function onRecoveryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setRecovering(next: boolean): void {
  recovering = next;
  listeners.forEach((listener) => listener());
}

async function reloadFreshShell(build: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  let stale: boolean;
  try {
    const response = await fetch('/', { cache: 'reload', signal: controller.signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return false;
    const html = await response.text();
    stale = !html.includes(new URL(build).pathname);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
  try {
    if (stale && 'caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('gamedevpl-shell-'))
          .map(async (name) => {
            const cache = await window.caches.open(name);
            await cache.delete('/index.html');
          }),
      );
    }
  } catch {
    // Cache Storage can be blocked even when service workers are available.
  }
  window.location.reload();
  return true;
}

// Null once spent, or when storage cannot stop a loop.
function takeAttempt(build: string): number | null {
  const key = `${RELOAD_KEY}:${build}`;
  try {
    const [count, at] = (window.sessionStorage.getItem(key) ?? '').split(':').map(Number);
    const used = count && at && Date.now() - at < ATTEMPT_WINDOW_MS ? count : 0;
    if (used >= attemptLimit) return null;
    window.sessionStorage.setItem(key, `${used + 1}:${Date.now()}`);
    return used;
  } catch {
    return null;
  }
}

async function recover(build: string, limit: number): Promise<void> {
  attemptLimit = recovering ? Math.max(attemptLimit, limit) : limit;
  if (recovering) return;
  setRecovering(true);
  for (let used = takeAttempt(build); used !== null; used = takeAttempt(build)) {
    const delay = ATTEMPT_DELAYS_MS[used] ?? 0;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (await reloadFreshShell(build)) return;
  }
  setRecovering(false);
}

// Call when nothing can render; no error means missing locale.
export function recoverPage(error?: unknown): void {
  const build = currentBuild;
  if (!build) return;
  const failedToLoad = error === undefined || (error instanceof Error && CHUNK_ERROR.test(error.message));
  // A render bug rarely heals; one fresh start is enough.
  const limit = failedToLoad ? ATTEMPT_DELAYS_MS.length : 1;
  if (navigator.onLine) void recover(build, limit);
  else window.addEventListener('online', () => void recover(build, limit), { once: true });
}

export function watchChunkRecovery(build = import.meta.url): () => void {
  currentBuild = build;
  const onPreloadError = (event: Event) => {
    const error: unknown = (event as Event & { payload?: unknown }).payload;
    if (!(error instanceof Error) || !CHUNK_ERROR.test(error.message) || !navigator.onLine) return;
    void recover(build, 1);
  };
  window.addEventListener('vite:preloadError', onPreloadError);
  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    currentBuild = undefined;
    recovering = false;
  };
}
