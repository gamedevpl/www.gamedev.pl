import { PLATFORM_HANDLE, RESERVED_HANDLES } from './creator-profile.js';

// `/games/<slug>`: handle-free address, canonical for games with a landing.
export const GAMES_PATH_SEGMENT = 'games';

// Whether `/<segment>/<slug>` can name a game page.
export function isGamePageSegment(segment: string): boolean {
  return segment === PLATFORM_HANDLE || segment === GAMES_PATH_SEGMENT || !RESERVED_HANDLES.has(segment);
}
