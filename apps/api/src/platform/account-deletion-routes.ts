import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isGamedevStudioAppClient } from './oauth-first-party.js';
import { clearSessionCookies } from './session-cookie.js';
import { runAccountDeletionSweep, scheduleAccountDeletion } from './account-deletion.js';
import { OperatorAccountDeletionError } from './erase-account.js';
import type { InternalAuthVerifier } from './internal-auth.js';
import type { Store } from './store.js';

const DeleteAccountBody = z.object({ confirmation: z.literal('DELETE') });

export interface AccountDeletionRoutesOptions {
  store: Store;
  adminUids?: ReadonlySet<string>;
  internalAuthVerifier: InternalAuthVerifier;
  now?: () => number;
  graceMs?: number;
  reapGames?: (onError: (slug: string, error: unknown) => void) => Promise<number>;
  eraseMemoryStore?: (vendor: string, storeId: string) => Promise<void>;
}

export function registerAccountDeletionRoutes(app: FastifyInstance, options: AccountDeletionRoutesOptions): void {
  const { store, adminUids, internalAuthVerifier } = options;
  app.delete('/api/me/account', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    // Session, or the Studio app's own grant (App Store 5.1.1(v)); never one a PAT approved.
    const grant = request.authMethod === 'oauth' ? request.oauthGrant : null;
    const appToken = isGamedevStudioAppClient(grant?.clientId) && grant?.viaPat === false;
    if (request.authMethod !== 'session' && !appToken) return reply.status(404).send({ error: 'not_found' });

    const body = DeleteAccountBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'confirmation required' });

    let deletion;
    try {
      deletion = await scheduleAccountDeletion({
        store,
        uid: request.user.uid,
        adminUids,
        now: options.now,
        graceMs: options.graceMs,
      });
    } catch (error) {
      if (error instanceof OperatorAccountDeletionError) {
        return reply.status(409).send({ error: 'operator accounts must be demoted before deletion' });
      }
      throw error;
    }
    if (!deletion) return reply.status(404).send({ error: 'account not found' });

    clearSessionCookies(request, reply);
    return reply.status(202).send({ scheduled: true, deleteAfter: deletion.scheduledFor });
  });

  app.post(
    '/api/internal/account-deletion-sweep',
    { config: { rateLimit: { max: 24, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!(await internalAuthVerifier.verify(request.headers.authorization))) {
        return reply.status(401).send({ error: 'unauthorized' });
      }

      const result = await runAccountDeletionSweep({
        store,
        adminUids,
        now: options.now,
        eraseMemoryStore: options.eraseMemoryStore,
      });
      for (const failure of result.failures) {
        request.log.error({ err: failure.error, uid: failure.uid }, 'account deletion sweep item failed');
      }
      if (result.operatorAccountsSkipped.length > 0) {
        request.log.error(
          { operatorUids: result.operatorAccountsSkipped },
          'account deletion sweep skipped operator accounts awaiting demotion',
        );
      }
      const gameFailures =
        (await options.reapGames?.((slug, err) => request.log.error({ slug, err }, 'game trash purge failed'))) ?? 0;
      const payload = {
        ...(gameFailures ? { gameFailures } : {}),
        scanned: result.scanned,
        deleted: result.deleted,
        failed: result.failures.length,
        operatorAccountsSkipped: result.operatorAccountsSkipped.length,
      };
      return result.failures.length > 0 || gameFailures ? reply.status(500).send(payload) : reply.send(payload);
    },
  );
}
