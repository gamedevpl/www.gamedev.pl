import type { FastifyRequest } from 'fastify';
import { normalizePathname } from './spa-paths.js';

const HASHED_SCRIPT = /^\/assets\/[^/]+\.js$/;

// Rationale: docs/frontend-chunk-recovery.md § Shells older than the fix.
export const STALE_ASSET_SCRIPT = `const KEY = 'gamedev_stale_asset_reload';
let last;
try {
  last = Number(sessionStorage.getItem(KEY)) || 0;
  if (Date.now() - last > 60000) sessionStorage.setItem(KEY, String(Date.now()));
} catch {
  last = Infinity;
}
if (Date.now() - last <= 60000) throw new Error('This asset is no longer available');
try {
  for (const name of await caches.keys()) {
    if (name.startsWith('gamedevpl-shell-')) await (await caches.open(name)).delete('/index.html');
  }
} catch {}
location.reload();
await new Promise(() => {});
export default {};
`;

// An import refetched by a service worker arrives as 'empty'.
const SCRIPT_DESTINATIONS = new Set<unknown>([undefined, 'script', 'empty']);

export function wantsStaleAssetScript(request: FastifyRequest): boolean {
  return (
    request.method === 'GET' &&
    HASHED_SCRIPT.test(normalizePathname(request.url)) &&
    SCRIPT_DESTINATIONS.has(request.headers['sec-fetch-dest'])
  );
}
