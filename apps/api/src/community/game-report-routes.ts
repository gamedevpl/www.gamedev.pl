import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MODERATION_FLAG_REASONS } from '@gamedevpl/contract';
import { canActOnSubmissionOrSlug } from '../platform/game-access-permissions.js';
import { InvalidTokenError, verifyToken } from '../platform/submission-token.js';
import { sanitizeCreatorText } from '../platform/submission-status.js';
import { notifyModerationFlag } from './moderation-flag-alert.js';
import type { ModerationFlagRoutesOptions } from './moderation-flags.js';

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
// A short operator pointer, not the DSA-precision notice (see ReportGameButton).
const MAX_PLAYER_NOTE = 500;
const MAX_REPLY = 1000;

const ReportParamsSchema = z.object({
  slug: z.string().trim().min(1).max(80).regex(SLUG_PATTERN, 'invalid slug'),
});

const ReportBodySchema = z.object({
  reason: z.enum(MODERATION_FLAG_REASONS),
  note: z.string().trim().min(1).max(MAX_PLAYER_NOTE),
});

const DraftReportBodySchema = z.object({
  reason: z.enum(MODERATION_FLAG_REASONS),
  note: z.string().trim().max(MAX_PLAYER_NOTE).default(''),
  // Studio messages carry no id, so the text identifies one.
  reply: z.string().trim().min(1).max(MAX_REPLY).optional(),
});

type GameReportRoutesOptions = Pick<
  ModerationFlagRoutesOptions,
  'store' | 'now' | 'isSlugPublished' | 'notifyFlagRaised' | 'submissionTokenSecret'
>;

export function registerGameReportRoutes(app: FastifyInstance, options: GameReportRoutesOptions): void {
  const { store, now, isSlugPublished, notifyFlagRaised, submissionTokenSecret } = options;
  const config = { rateLimit: { max: 8, timeWindow: '1 hour' } };

  // Player-facing report, into the same queue as a reviewer's flag.
  app.post('/api/games/:slug/report', { config }, async (request, reply) => {
    if (!store) return reply.status(503).send({ error: 'store_unavailable' });
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });

    const params = ReportParamsSchema.safeParse(request.params ?? {});
    if (!params.success) {
      return reply.status(400).send({ error: params.error.issues[0]?.message ?? 'invalid slug' });
    }
    const body = ReportBodySchema.safeParse(request.body ?? {});
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0]?.message ?? 'invalid request' });
    }

    const published = (await isSlugPublished?.(params.data.slug)) ?? false;
    if (!published) return reply.status(404).send({ error: 'game not found' });

    const sanitized = sanitizeCreatorText(body.data.note, { singleLine: false }).slice(0, MAX_PLAYER_NOTE);
    if (!sanitized) return reply.status(400).send({ error: 'note is required' });

    // Not content-moderated: quoting the abuse is the evidence operators need.
    const { flag, reopened } = await store.raiseModerationFlag({
      slug: params.data.slug,
      source: 'player',
      reason: body.data.reason,
      note: sanitized,
      raisedByUid: request.user.uid,
      gameVersion: null,
      createdAt: new Date(now()).toISOString(),
    });
    request.log.warn({ slug: flag.slug, reason: flag.reason }, 'player reported a game');
    await notifyModerationFlag(notifyFlagRaised, request.log, flag, reopened);
    return reply.send({ ok: true });
  });

  // A creator reporting what the AI made in their own draft.
  app.post('/api/submissions/:token/report', { config }, async (request, reply) => {
    if (!store || !submissionTokenSecret) return reply.status(503).send({ error: 'store_unavailable' });
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });

    let jobId: number;
    try {
      jobId = verifyToken(z.string().parse((request.params as { token?: string }).token), submissionTokenSecret);
    } catch (error) {
      if (error instanceof InvalidTokenError) return reply.status(400).send({ error: 'invalid token' });
      throw error;
    }
    const body = DraftReportBodySchema.safeParse(request.body ?? {});
    if (!body.success) {
      return reply.status(400).send({ error: body.error.issues[0]?.message ?? 'invalid request' });
    }

    const record = await store.getSubmission(jobId);
    if (!record || !(await canActOnSubmissionOrSlug(store, record, request.user.uid, 'read'))) {
      return reply.status(404).send({ error: 'game not found' });
    }

    const note = sanitizeCreatorText(body.data.note, { singleLine: false }).slice(0, MAX_PLAYER_NOTE);
    const quoted = sanitizeCreatorText(body.data.reply ?? '', { singleLine: false }).slice(0, MAX_REPLY);
    if (!note && !quoted) return reply.status(400).send({ error: 'note is required' });

    const { flag, reopened } = await store.raiseModerationFlag({
      // The colon keeps an unnamed draft off any real slug.
      slug: record.slug ?? `draft:${jobId}`,
      source: 'player',
      reason: body.data.reason,
      note: [`[draft, job ${jobId}]`, note, quoted && `AI reply: ${quoted}`].filter(Boolean).join('\n'),
      raisedByUid: request.user.uid,
      gameVersion: null,
      createdAt: new Date(now()).toISOString(),
    });
    request.log.warn({ slug: flag.slug, reason: flag.reason, jobId }, 'creator reported a draft');
    await notifyModerationFlag(notifyFlagRaised, request.log, flag, reopened);
    return reply.send({ ok: true });
  });
}
