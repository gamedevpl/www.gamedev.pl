import type { FastifyInstance } from 'fastify';
import { endOpenAgentSessions } from '../agent-surface/agent-session-revocation.js';
import { scopeHasMcp } from './oauth-scopes.js';
import { flagGate } from './step-up.js';
import type { Store } from './store.js';

// Revoking a connected app's grant from account settings.
export function registerOAuthGrantRevokeRoute(app: FastifyInstance, store: Store): void {
  const revokeGate = flagGate(
    app,
    'oauth_grant.revoke',
    (request) => (request.params as { grantId?: string }).grantId?.slice(0, 128) || null,
    { late: true },
  );
  app.delete(
    '/api/me/oauth-grants/:grantId',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } }, preHandler: revokeGate.preHandler },
    async (request, reply) => {
      const uid = request.user?.uid;
      if (!uid) return reply.status(401).send({ error: 'unauthorized' });
      const grantId = (request.params as { grantId: string }).grantId;
      const existing = await store.getOAuthGrant(grantId);
      if (!existing || existing.ownerUid !== uid) return reply.status(404).send({ error: 'not_found' });
      if (!(await revokeGate.consume(request, reply))) return reply;
      const revoked = await store.revokeOAuthGrant(grantId, uid);
      if (!revoked) return reply.status(404).send({ error: 'not_found' });
      if (existing && scopeHasMcp(existing.scope)) {
        await endOpenAgentSessions(store, uid);
      }
      return reply.status(204).send();
    },
  );
}
