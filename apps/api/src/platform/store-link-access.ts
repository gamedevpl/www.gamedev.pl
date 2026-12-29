import type { FastifyRequest } from 'fastify';
import { isGamedevStudioAppClient } from './oauth-first-party.js';

// Store links: browser session or the Studio app's own login only.
export type StoreLinkWriter = 'web' | 'app';

export function storeLinkWriter(request: FastifyRequest): StoreLinkWriter | null {
  if (request.authMethod === 'session') return 'web';
  const grant = request.authMethod === 'oauth' ? request.oauthGrant : null;
  return grant && isGamedevStudioAppClient(grant.clientId) && grant.viaPat === false ? 'app' : null;
}
