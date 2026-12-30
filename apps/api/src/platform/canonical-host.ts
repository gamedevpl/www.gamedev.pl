import type { FastifyInstance } from 'fastify';
import { registerGameSlugAliasRedirect } from './game-slug-alias.js';

export { composeRewriteUrl } from './game-slug-alias.js';

// Cloud Run domain mappings cannot 301 apex to www; we do.
export function registerCanonicalHostRedirect(app: FastifyInstance, canonicalHostRaw: string | undefined): void {
  registerGameSlugAliasRedirect(app);
  const canonicalHost = canonicalHostRaw?.trim();
  const apexHost = canonicalHost?.startsWith('www.') ? canonicalHost.slice(4) : undefined;
  if (!canonicalHost || !apexHost) return;
  // Only the exact apex: run.app, localhost and www itself stay untouched.
  app.addHook('onRequest', async (request, reply) => {
    if (request.headers.host === apexHost) {
      return reply.redirect(`https://${canonicalHost}${request.url}`, 301);
    }
  });
}
