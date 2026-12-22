// The Studio app's OAuth redirect: an HTTPS path on our origin, claimed by the app via
// universal links / App Links (apps/web/scripts/generate-app-links.mjs). Unlike a custom
// scheme, no other app can claim it.

import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { canonicalAppBaseUrl } from './canonical-app-url.js';

export const STUDIO_APP_CALLBACK_PATH = '/oauth/app-callback';

export function studioAppRedirectUri(): string {
  return `${canonicalAppBaseUrl()}${STUDIO_APP_CALLBACK_PATH}`;
}

const STUDIO_ANDROID_PACKAGE = 'pl.gamedev.studio';

// On Android, Chrome keeps a same-site redirect (consent page -> callback) in the
// Custom Tab instead of handing it to the App Link, so the page offers an explicit
// intent:// hop to the app. The code is read from location.search on the client only
// and never written into the served HTML.
const FALLBACK_SCRIPT = `(function () {
  var q = location.search;
  history.replaceState(null, '', location.pathname);
  if (!/Android/i.test(navigator.userAgent) || !q) return;
  var href = 'intent://' + location.host + location.pathname + q +
    '#Intent;scheme=https;package=${STUDIO_ANDROID_PACKAGE};end';
  var a = document.getElementById('open-app');
  a.href = href;
  a.hidden = false;
  location.href = href;
})();`;

const FALLBACK_SCRIPT_HASH = createHash('sha256').update(FALLBACK_SCRIPT).digest('base64');

export const STUDIO_APP_CALLBACK_CSP = [
  "default-src 'none'",
  `script-src 'sha256-${FALLBACK_SCRIPT_HASH}'`,
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Gamedev.pl Studio</title>
<style>body{font:16px system-ui,sans-serif;margin:2rem;text-align:center}
a{display:inline-block;margin-top:1rem;padding:.8rem 1.4rem;border-radius:8px;background:#00e4ac;color:#0f1418;text-decoration:none;font-weight:600}</style></head>
<body><p>Return to the Gamedev.pl Studio app to finish signing in.</p>
<a id="open-app" hidden>Open Gamedev.pl Studio</a>
<script>${FALLBACK_SCRIPT}</script></body></html>`;

export function registerStudioAppLinkRoutes(app: FastifyInstance): void {
  // Reached only when the OS did not open the app; the code stays out of the page.
  app.get(STUDIO_APP_CALLBACK_PATH, async (_request, reply) => {
    return reply
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header('content-security-policy', STUDIO_APP_CALLBACK_CSP)
      .send(FALLBACK_HTML);
  });
}
