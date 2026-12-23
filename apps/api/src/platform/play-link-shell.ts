import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { DRAFT_PLAY_OPEN_PREFIX } from '@gamedevpl/contract';

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

// App play links land here: the live shell, never a cached one.
export function registerPlayLinkShell(app: FastifyInstance, distDir = process.env.WEB_DIST_DIR?.trim()): void {
  const webDistDir = distDir && existsSync(path.join(distDir, 'index.html')) ? distDir : null;
  app.get(`${DRAFT_PLAY_OPEN_PREFIX}:slug`, async (request, reply) => {
    const { slug } = request.params as { slug?: string };
    if (!slug || !SLUG_PATTERN.test(slug)) return reply.status(404).send({ error: 'not found' });
    reply
      .header('cache-control', 'no-store')
      .header('x-robots-tag', 'noindex')
      .header('referrer-policy', 'no-referrer');
    // Without a web build (Vite dev), the fragment survives a redirect.
    if (!webDistDir) return reply.redirect(`/embed/${slug}`, 302);
    const html = await readFile(path.join(webDistDir, 'index.html'), 'utf8');
    return reply.type('text/html; charset=utf-8').send(html);
  });
}
