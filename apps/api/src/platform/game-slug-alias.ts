// API calls accept public slugs; old page addresses redirect.
import type { IncomingMessage } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { hasPublicGameSlug, publicGameSlug, storedGameSlug } from '@gamedevpl/contract';
import { isGamePageSegment } from './game-page-segment.js';

// Fastify `rewriteUrl` step: the handlers only know stored slugs.
export function rewriteGameSlugAliasUrl(url: string): string {
  if (!url.startsWith('/api/')) return url;
  const query = url.indexOf('?');
  const path = query < 0 ? url : url.slice(0, query);
  const rest = query < 0 ? '' : url.slice(query);
  const segments = path.split('/');
  let changed = false;
  for (let i = 2; i < segments.length; i++) {
    const stored = storedGameSlug(segments[i] ?? '');
    if (stored !== segments[i]) {
      segments[i] = stored;
      changed = true;
    }
  }
  return changed ? segments.join('/') + rest : url;
}

export function composeRewriteUrl(first: (req: IncomingMessage) => string) {
  return (req: IncomingMessage): string => rewriteGameSlugAliasUrl(first(req));
}

const PAGE_PATH = /^\/([a-z][a-z0-9_]{2,23}|play|ay|ai|draft|embed)\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/[a-z]+)?$/;

// Public address of a stored-slug page path, else null.
export function publicGamePagePath(pathname: string): string | null {
  const match = pathname.match(PAGE_PATH);
  if (!match?.[1] || !match[2] || !hasPublicGameSlug(match[2])) return null;
  const [, prefix, slug, tail = ''] = match;
  const isPlay = ['play', 'ay', 'ai', 'draft', 'embed'].includes(prefix);
  if (!isPlay && !isGamePageSegment(prefix)) return null;
  if (isPlay && tail) return null;
  return `/${prefix}/${publicGameSlug(slug)}${tail}`;
}

// Permanent, so bookmarks and search results move too.
export function registerGameSlugAliasRedirect(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    const url = request.url;
    if (url.startsWith('/api/')) return;
    const query = url.indexOf('?');
    const target = publicGamePagePath(query < 0 ? url : url.slice(0, query));
    if (!target) return;
    return reply.redirect(target + (query < 0 ? '' : url.slice(query)), 301);
  });
}
