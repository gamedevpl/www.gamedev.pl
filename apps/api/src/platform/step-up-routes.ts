import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { STEP_UP_ACTIONS, type StepUpChallengeResponse } from '@gamedevpl/contract';
import type { AppleAuthVerifier } from './apple-auth.js';
import type { GoogleAuthVerifier } from './auth.js';
import { maskEmail, registerEmailCodeRoutes } from './step-up-email-code.js';
import { registerPasskeyRoutes } from './passkey-routes.js';
import { StepUpService, type ProofResult, type StepUpDeps } from './step-up.js';
import type { Store } from './store.js';

const ChallengeBody = z.object({
  action: z.enum(STEP_UP_ACTIONS),
  resource: z.string().min(1).max(128),
  accountHint: z.string().min(1).max(64).optional(),
});

const VerifyBody = z.object({
  challengeId: z.string().min(1).max(64),
  method: z.enum(['passkey', 'apple', 'google', 'email_otp', 'dev']),
  proof: z
    .object({
      idToken: z.string().min(1).max(8192).optional(),
      code: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
      credential: z.record(z.string(), z.unknown()).optional(),
    })
    .passthrough(),
});

export function registerStepUp(
  app: FastifyInstance,
  store: Store,
  google?: GoogleAuthVerifier,
  apple?: AppleAuthVerifier,
  extra: Partial<StepUpDeps> = {},
): StepUpService {
  const service = new StepUpService({ store, google, apple, ...extra });
  app.decorate('stepUp', service);

  app.post(
    '/api/me/step-up/challenge',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!request.user) return reply.status(401).send({ error: 'authentication required' });
      if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });
      const body = ChallengeBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'invalid request' });
      const { action, resource, accountHint } = body.data;
      // The app's account differs from this browser session's.
      if (accountHint !== undefined && accountHint !== service.accountHint(request.user.uid)) {
        return reply.status(409).send({ error: 'account_mismatch' });
      }
      const methods = service.canIssue(request) ? await service.methodsFor(request.user, action) : [];
      if (methods.length === 0) return reply.status(403).send(await service.required(request, action, resource));
      const { challenge, webauthn } = await service.createChallenge(request.user, action, resource);
      const response: StepUpChallengeResponse = {
        challengeId: challenge.id,
        expiresAt: new Date(challenge.expiresAt).toISOString(),
        methods,
        providerNonce: challenge.providerNonce,
        ...(webauthn ? { webauthn } : {}),
        ...(methods.includes('email_otp') && request.user.email ? { email: maskEmail(request.user.email) } : {}),
      };
      return reply.send(response);
    },
  );

  app.post(
    '/api/me/step-up/verify',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!request.user) return reply.status(401).send({ error: 'authentication required' });
      if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });
      const body = VerifyBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'invalid request' });
      const user = request.user;
      if (!service.canIssue(request)) {
        return reply.status(403).send({ error: 'step_up_unavailable' });
      }
      const { method, proof } = body.data;
      if (method === 'email_otp') return verifyEmailCode(request, reply, body.data.challengeId, proof.code);
      const challenge = await store.stepUp.consumeChallenge(body.data.challengeId, user.uid, service.now());
      if (!challenge) return reply.status(400).send({ error: 'challenge_invalid' });
      if (!(await service.methodsFor(user, challenge.action)).includes(method)) {
        return reply.status(400).send({ error: 'method_unavailable' });
      }

      let result: ProofResult;
      if (method === 'dev') result = service.devProof(user);
      else if (method === 'google' || method === 'apple') {
        result = proof.idToken
          ? await service.verifyProviderToken(user, challenge, method, proof.idToken)
          : { ok: false, reason: 'invalid_token' };
      } else result = await service.verifyPasskey(user, challenge, proof.credential);

      if (!result.ok) {
        request.log.warn({ stepUp: 'verify_failed', method, reason: result.reason, uid: user.uid }, 'step-up');
        return reply.status(401).send({ error: 'step_up_failed', reason: result.reason });
      }
      const grant = await service.issueGrant(challenge, method, result.authAt);
      return reply.send({ ...grant, expiresAt: new Date(grant.expiresAt).toISOString() });
    },
  );

  const verifyEmailCode = registerEmailCodeRoutes(app, store, service);
  registerPasskeyRoutes(app, store, service);
  return service;
}
