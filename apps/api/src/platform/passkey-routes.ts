import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  STEP_UP_ACCOUNT_RESOURCE,
  type PasskeyListResponse,
  type PasskeyRegisterOptionsResponse,
} from '@gamedevpl/contract';
import { passkeySummary, registrationOptions, verifyRegistration } from './passkeys.js';
import { notifySecurity, STEP_UP_TTL_MS, type StepUpService } from './step-up.js';
import type { Store } from './store.js';
import { MAX_PASSKEYS_PER_ACCOUNT } from '../store/slices/passkeys.js';

const VerifyBody = z.object({
  challengeId: z.string().min(1).max(64),
  credential: z.record(z.string(), z.unknown()),
  name: z.string().trim().min(1).max(60).optional(),
});

const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 hour' } } });

// Router params and step-up resources stop at 128 characters.
export const MAX_PASSKEY_ID_LENGTH = 128;

export function registerPasskeyRoutes(app: FastifyInstance, store: Store, service: StepUpService): void {
  const passkeys = store.stepUp.passkeys;
  const addGate = service.gate('passkey.add', () => STEP_UP_ACCOUNT_RESOURCE, { always: true, late: true });
  const removeGate = service.gate(
    'passkey.remove',
    (request) => (request.params as { id?: string }).id?.slice(0, MAX_PASSKEY_ID_LENGTH) || null,
    { always: true, late: true },
  );

  app.get('/api/me/passkeys', limit(120), async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    const rows = await passkeys.list(request.user.uid);
    const body: PasskeyListResponse = { passkeys: rows.map(passkeySummary) };
    return reply.send(body);
  });

  // Passkeys confirm step-ups, so adding one always needs a grant.
  app.post(
    '/api/me/passkeys/register/options',
    { ...limit(20), preHandler: addGate.preHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) return reply.status(401).send({ error: 'authentication required' });
      if (!service.canIssue(request)) return reply.status(403).send({ error: 'step_up_unavailable' });
      const existing = await passkeys.list(user.uid);
      if (existing.length >= MAX_PASSKEYS_PER_ACCOUNT) return reply.status(409).send({ error: 'too_many_passkeys' });
      const options = await registrationOptions(service.rp, user, existing);
      const nowMs = service.now();
      const challengeId = randomBytes(16).toString('base64url');
      await store.stepUp.createChallenge({
        id: challengeId,
        uid: user.uid,
        action: 'passkey.add',
        resource: STEP_UP_ACCOUNT_RESOURCE,
        providerNonce: '',
        webauthnChallenge: options.challenge,
        createdAt: nowMs,
        expiresAt: nowMs + STEP_UP_TTL_MS,
      });
      const body: PasskeyRegisterOptionsResponse = { challengeId, options: { ...options } };
      return reply.send(body);
    },
  );

  app.post(
    '/api/me/passkeys/register/verify',
    { ...limit(20), preHandler: addGate.preHandler },
    async (request, reply) => {
      const user = request.user;
      if (!user) return reply.status(401).send({ error: 'authentication required' });
      const body = VerifyBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'invalid request' });
      const challenge = await store.stepUp.consumeChallenge(body.data.challengeId, user.uid, service.now());
      if (!challenge || challenge.action !== 'passkey.add' || !challenge.webauthnChallenge) {
        return reply.status(400).send({ error: 'challenge_invalid' });
      }
      const verified = await verifyRegistration(service.rp, challenge.webauthnChallenge, body.data.credential as never);
      if (!verified) return reply.status(400).send({ error: 'passkey_invalid' });
      // Ids must fit the removal route and step-up resource limits.
      if (verified.id.length > MAX_PASSKEY_ID_LENGTH) return reply.status(400).send({ error: 'passkey_unsupported' });
      if ((await passkeys.list(user.uid)).length >= MAX_PASSKEYS_PER_ACCOUNT) {
        return reply.status(409).send({ error: 'too_many_passkeys' });
      }
      if (!(await addGate.consume(request, reply))) return reply;
      const at = new Date(service.now()).toISOString();
      const record = { ...verified, uid: user.uid, name: body.data.name ?? 'Passkey', createdAt: at };
      const added = await passkeys.add(record);
      if (added !== 'added') {
        return reply.status(409).send({ error: added === 'full' ? 'too_many_passkeys' : 'passkey_exists' });
      }
      await notifySecurity(app, request.log, {
        uid: user.uid,
        event: 'passkey_added',
        key: record.id.slice(0, 32),
        title: record.name,
        link: '/account',
      });
      return reply.send({ passkey: passkeySummary(record) });
    },
  );

  app.delete('/api/me/passkeys/:id', { ...limit(20), preHandler: removeGate.preHandler }, async (request, reply) => {
    const user = request.user;
    if (!user) return reply.status(401).send({ error: 'authentication required' });
    const id = (request.params as { id: string }).id;
    const row = await passkeys.get(id);
    if (!row || row.uid !== user.uid) return reply.status(404).send({ error: 'not_found' });
    if (!(await removeGate.consume(request, reply))) return reply;
    await passkeys.remove(user.uid, id);
    return reply.status(204).send();
  });
}
