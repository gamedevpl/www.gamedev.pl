import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { StepUpEmailCodeResponse } from '@gamedevpl/contract';
import { canonicalAppBaseUrl } from './canonical-app-url.js';
import { stepUpRequester, type StepUpService } from './step-up.js';
import type { Store } from './store.js';
import { normalizeLocale } from '../notifications/email-templates.js';
import { createMailerFromEnv, type EmailMessage } from '../notifications/mailer.js';
import { describeStepUpAction, stepUpCodeEmail, stepUpRequestTime } from '../notifications/step-up-code-email.js';

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;

const SendBody = z.object({ challengeId: z.string().min(1).max(64) });

// g***@t***.pl: enough to recognise, not enough to harvest.
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
}

// Coarse device hint from what the request already says; no lookups.
export function describeDevice(request: FastifyRequest): string | undefined {
  const agent = request.headers['user-agent'] ?? '';
  const device = /iPhone/.test(agent)
    ? 'iPhone'
    : /iPad/.test(agent)
      ? 'iPad'
      : /Android/.test(agent)
        ? 'Android'
        : /Macintosh/.test(agent)
          ? 'Mac'
          : /Windows/.test(agent)
            ? 'Windows'
            : /Linux/.test(agent)
              ? 'Linux'
              : undefined;
  const client = request.authMethod === 'oauth' ? 'Studio app' : agent ? 'browser' : undefined;
  return [device, client].filter(Boolean).join(', ') || undefined;
}

// Sends email codes; returns the checker the verify route uses.
export function registerEmailCodeRoutes(app: FastifyInstance, store: Store, service: StepUpService) {
  // Without a real mailer, codes are not offered at all.
  const mailer = process.env.RESEND_API_KEY?.trim() ? createMailerFromEnv() : undefined;
  if (mailer)
    service.codeSender ??= (message: EmailMessage, key: string) =>
      mailer.send(message, { idempotencyKey: key }).then(() => undefined);

  app.post(
    '/api/me/step-up/email-code',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour', keyGenerator: (request) => request.clientIp } } },
    async (request, reply) => {
      const user = request.user;
      if (!user) return reply.status(401).send({ error: 'authentication required' });
      if (!service.canIssue(request)) return reply.status(403).send({ error: 'step_up_unavailable' });
      const body = SendBody.safeParse(request.body);
      if (!body.success) return reply.status(400).send({ error: 'invalid request' });
      const nowMs = service.now();
      const challenge = await store.stepUp.getChallenge(body.data.challengeId);
      if (!challenge || challenge.uid !== user.uid || challenge.usedAt !== undefined || challenge.expiresAt <= nowMs) {
        return reply.status(400).send({ error: 'challenge_invalid' });
      }
      // Only the account's sign-in address, never one from the request.
      if (!user.email || !(await service.methodsFor(user, challenge.action)).includes('email_otp')) {
        return reply.status(400).send({ error: 'method_unavailable' });
      }
      if (!(await store.stepUp.recordEmailSend(user.uid, nowMs))) {
        return reply.status(429).send({ error: 'too_many_codes' });
      }
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      const requester = stepUpRequester(request);
      const expiresAt = nowMs + EMAIL_CODE_TTL_MS;
      const hash = service.emailCodeHash(challenge, requester, code);
      if (!(await store.stepUp.setEmailCode(challenge.id, { uid: user.uid, requester }, hash, expiresAt, nowMs))) {
        return reply.status(400).send({ error: 'challenge_invalid' });
      }
      const locale = normalizeLocale(user.locale);
      const title = challenge.action.startsWith('game.')
        ? ((await store.getSubmissionBySlug(challenge.resource))?.title?.trim() ?? challenge.resource)
        : challenge.resource;
      const message = stepUpCodeEmail({
        to: user.email,
        locale,
        name: user.handle,
        code,
        what: describeStepUpAction(locale, challenge.action, title),
        requestedAt: stepUpRequestTime(locale, new Date(nowMs)),
        device: describeDevice(request),
        logoUrl: `${canonicalAppBaseUrl()}/icons/icon-192.png`,
      });
      try {
        await service.codeSender!(message, `step-up-code:${challenge.id}:${nowMs}`);
      } catch (error) {
        request.log.warn({ err: error, uid: user.uid }, 'step-up code email failed');
        return reply.status(502).send({ error: 'email_failed' });
      }
      const response: StepUpEmailCodeResponse = {
        sentTo: maskEmail(user.email),
        expiresAt: new Date(expiresAt).toISOString(),
      };
      return reply.send(response);
    },
  );

  return async (request: FastifyRequest, reply: FastifyReply, challengeId: string, code?: string) => {
    const user = request.user!;
    if (!code) return reply.status(400).send({ error: 'invalid request' });
    const nowMs = service.now();
    const challenge = await store.stepUp.getChallenge(challengeId);
    if (!challenge || challenge.uid !== user.uid) return reply.status(400).send({ error: 'challenge_invalid' });
    if (!(await service.methodsFor(user, challenge.action)).includes('email_otp')) {
      return reply.status(400).send({ error: 'method_unavailable' });
    }
    const requester = stepUpRequester(request);
    const hash = service.emailCodeHash(challenge, requester, code);
    const result = await store.stepUp.tryEmailCode(challengeId, { uid: user.uid, requester }, hash, nowMs);
    if (!result.ok) {
      request.log.warn(
        { stepUp: 'verify_failed', method: 'email_otp', reason: result.reason, uid: user.uid },
        'step-up',
      );
      const status = result.reason === 'challenge_invalid' ? 400 : 401;
      return reply
        .status(status)
        .send({ error: status === 400 ? 'challenge_invalid' : 'step_up_failed', reason: result.reason });
    }
    const grant = await service.issueGrant(result.challenge, 'email_otp', nowMs);
    return reply.send({ ...grant, expiresAt: new Date(grant.expiresAt).toISOString() });
  };
}
