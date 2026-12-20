// The Studio app's OAuth redirect: an HTTPS path on our origin, claimed by the app via
// universal links / App Links (apps/web/scripts/generate-app-links.mjs). Unlike a custom
// scheme, no other app can claim it.

import type { FastifyInstance } from 'fastify';
import { canonicalAppBaseUrl } from './canonical-app-url.js';

export const STUDIO_APP_CALLBACK_PATH = '/oauth/app-callback';

export function studioAppRedirectUri(): string {
  return `${canonicalAppBaseUrl()}${STUDIO_APP_CALLBACK_PATH}`;
}

const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Gamedev.pl Studio</title></head>
<body><p>Return to the Gamedev.pl Studio app to finish signing in.</p></body></html>`;

export function registerStudioAppLinkRoutes(app: FastifyInstance): void {
  // Reached only when the OS did not open the app; the code stays out of the page.
  app.get(STUDIO_APP_CALLBACK_PATH, async (_request, reply) => {
    return reply
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .send(FALLBACK_HTML);
  });
}
