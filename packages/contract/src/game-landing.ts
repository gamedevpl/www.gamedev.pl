// Operator-approved landing HTML, sandboxed like a game.

// The iframe attribute. Popups escape so store links open as normal pages.
export const GAME_LANDING_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';

// Header form: the URL opened directly is sandboxed too.
export const GAME_LANDING_CSP_HEADER =
  `sandbox ${GAME_LANDING_SANDBOX}; ` +
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; " +
  'img-src data: blob: https:; media-src data: blob: https:; font-src data:; ' +
  'frame-src https://www.youtube-nocookie.com; ' +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

// Ceiling for one stored landing document.
export const GAME_LANDING_MAX_BYTES = 4 * 1024 * 1024;

// Messages a landing posts to the page around it.
export const GAME_LANDING_MESSAGE_SOURCE = 'gamedev-landing';

export type GameLandingMessage =
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'play-together' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'details' }
  | { source: typeof GAME_LANDING_MESSAGE_SOURCE; type: 'navigate'; path: string };

// Same-site paths only: one leading slash, no scheme or host.
const LANDING_NAVIGATE_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/%]*(?:\?[A-Za-z0-9\-._~=&%]*)?(?:#[A-Za-z0-9\-._~]*)?$/;

// The message, or null for anything else a frame might post.
export function parseGameLandingMessage(data: unknown): GameLandingMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const raw = data as Record<string, unknown>;
  if (raw.source !== GAME_LANDING_MESSAGE_SOURCE) return null;
  switch (raw.type) {
    case 'play':
    case 'play-together':
    case 'details':
      return { source: GAME_LANDING_MESSAGE_SOURCE, type: raw.type };
    case 'navigate':
      return typeof raw.path === 'string' && raw.path.length <= 512 && LANDING_NAVIGATE_PATH.test(raw.path)
        ? { source: GAME_LANDING_MESSAGE_SOURCE, type: 'navigate', path: raw.path }
        : null;
    default:
      return null;
  }
}
