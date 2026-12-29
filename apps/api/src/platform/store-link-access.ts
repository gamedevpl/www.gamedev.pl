import type { FastifyRequest } from 'fastify';
import { isGamedevStudioAppClient } from './oauth-first-party.js';

// Who may change a game's store listings and campaign links: a person in the browser, or the
// gamedev.pl Studio app signed in with its own login. Store links send players off
// gamedev.pl, so every other credential is refused: personal access tokens (and the cookie
// traded for one), the app signed in through a token, and every other OAuth client
// (agents, MCP connectors, the CLI).
export type StoreLinkWriter = 'web' | 'app';

export function storeLinkWriter(request: FastifyRequest): StoreLinkWriter | null {
  if (request.authMethod === 'session') return 'web';
  const grant = request.authMethod === 'oauth' ? request.oauthGrant : null;
  return grant && isGamedevStudioAppClient(grant.clientId) && grant.viaPat === false ? 'app' : null;
}
