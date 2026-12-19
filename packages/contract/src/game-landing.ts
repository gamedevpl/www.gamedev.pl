// Operator-approved landing HTML, sandboxed like a game.

// The iframe attribute. No popups: outside links go through an `open` message.
export const GAME_LANDING_SANDBOX = 'allow-scripts';

// Header form: the URL opened directly is sandboxed too.
export const GAME_LANDING_CSP_HEADER =
  `sandbox ${GAME_LANDING_SANDBOX}; ` +
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; " +
  'img-src data: blob:; media-src data: blob:; font-src data:; ' +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

// Ceiling for one stored landing document.
export const GAME_LANDING_MAX_BYTES = 4 * 1024 * 1024;

// Messages a landing posts to the page around it.
export const GAME_LANDING_MESSAGE_SOURCE = 'gamedev-landing';

export type GameLandingMessage =
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'ready' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play-together' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'details' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'navigate'; path: string }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'open'; url: string };

// Hosts a landing may open in a new tab: the game stores.
export const GAME_LANDING_OPEN_HOSTS: readonly string[] = ['apps.apple.com', 'play.google.com', 'store.epicgames.com'];

// An https URL on an allowed host, normalized; else null.
export function gameLandingOpenUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 512) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  return GAME_LANDING_OPEN_HOSTS.includes(url.hostname) ? url.href : null;
}

// Same-site paths only: one leading slash, no scheme or host.
const LANDING_NAVIGATE_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/%]*(?:\?[A-Za-z0-9\-._~=&%]*)?(?:#[A-Za-z0-9\-._~]*)?$/;

// The message, or null for anything else a frame might post.
export function parseGameLandingMessage(data: unknown): GameLandingMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const raw = data as Record<string, unknown>;
  if (raw.source !== GAME_LANDING_MESSAGE_SOURCE) return null;
  switch (raw.type) {
    case 'ready':
    case 'play':
    case 'play-together':
    case 'details':
      return { source: GAME_LANDING_MESSAGE_SOURCE, type: raw.type };
    case 'navigate':
      return typeof raw.path === 'string' && raw.path.length <= 512 && LANDING_NAVIGATE_PATH.test(raw.path)
        ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'navigate', path: raw.path }
        : null;
    case 'open': {
      const url = gameLandingOpenUrl(raw.url);
      return url ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'open', url } : null;
    }
    default:
      return null;
  }
}
