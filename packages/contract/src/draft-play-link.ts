// Not a cookie: Firebase Hosting forwards only `__session` to Cloud Run.
export const DRAFT_PLAY_HEADER = 'x-gdp-draft-play';
// Under /api/, so no service worker answers it from a cached shell.
export const DRAFT_PLAY_OPEN_PREFIX = '/api/draft-play/open/';
