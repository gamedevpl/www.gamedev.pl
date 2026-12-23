import type { FastifyInstance } from 'fastify';
import { LANDING_TAG, LANDING_SIGNALS } from '@gamedevpl/contract';
import { z } from 'zod';
import { landingTickets } from './landing-ticket.js';
import { canActOnSlug } from '../platform/game-access-permissions.js';
import { isReviewer } from '../platform/reviewer-role.js';
import type { Store } from '../platform/store.js';
import { isBotUserAgent } from './bot-agent.js';
import { isVisitTelemetryRateLimited } from './visit-telemetry-limit.js';
import { parseXConversionsConfig, TWCLID, xConversions, type XConversions } from './x-conversions.js';

const tag = z
  .string()
  .max(40)
  .regex(/^[a-z0-9._-]+$/)
  .optional();
const slugSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const body = z
  .object({
    slug: slugSchema,
    ticket: z.string().max(100),
    tags: z.object({ utmSource: tag, utmMedium: tag, utmCampaign: tag }).strict().nullable(),
    signals: z.array(z.enum(LANDING_SIGNALS)).min(1).max(LANDING_SIGNALS.length),
    twclid: z.string().regex(TWCLID).optional(),
  })
  .strict();

const field = z.string().regex(LANDING_TAG);
const campaign = z
  .object({
    action: z.enum(['add', 'remove']),
    tags: z
      .object({
        utmSource: field,
        utmMedium: field.optional(),
        utmCampaign: field.optional(),
      })
      .strict(),
  })
  .strict();

interface Options {
  secret: string;
  store: Store;
  available: (slug: string) => Promise<boolean>;
  keepsVisit: (id: string) => Promise<boolean>;
  reviewerUids: Set<string>;
  adminUids: Set<string>;
  now?: () => number;
  // Off without X_CONVERSIONS.
  xConversions?: XConversions | null;
}
export function registerLandingStats(app: FastifyInstance, options: Options) {
  const { store, now = Date.now } = options;
  const limits = new Map<string, number[]>();
  const openings = new Map<string, number[]>();
  const tickets = landingTickets(options.secret, now);
  const ads =
    options.xConversions !== undefined
      ? options.xConversions
      : xConversions(parseXConversionsConfig(process.env.X_CONVERSIONS), fetch, (err) =>
          app.log.warn({ err }, 'x conversion not sent'),
        );
  app.post('/api/telemetry/landing', { bodyLimit: 1024 }, async (request, reply) => {
    const at = now();
    if (isVisitTelemetryRateLimited(limits, request.clientIp, at)) return reply.code(429).send();
    const result = body.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'invalid landing metrics' });
    const { ticket, slug, tags, signals, twclid } = result.data;
    const view = tickets.verify(slug, ticket);
    if (!view) return reply.code(202).send({ accepted: 0 });
    if (signals.includes('visits') && !signals.includes('views'))
      return reply.code(400).send({ error: 'visit requires view' });
    if (signals.includes('views') && isVisitTelemetryRateLimited(openings, request.clientIp + ':' + slug, at, 15))
      return reply.code(429).send();
    const uid = request.user?.uid;
    if (
      isBotUserAgent(request.headers['user-agent']) ||
      uid?.startsWith('bot:') ||
      request.user?.tier === 'blocked' ||
      isReviewer(uid, options.reviewerUids, options.adminUids) ||
      !(await options.keepsVisit(view.id)) ||
      !(await options.available(slug))
    )
      return reply.code(202).send({ accepted: 0 });
    const accepted = await store.landingStats.record(slug, view, tags, signals);
    // X gets only its own click id, after the opening check.
    if (ads && twclid && accepted && signals.includes('stores')) await ads.storeClick(slug, twclid, view.id, at);
    return reply.code(202).send({ accepted });
  });
  app.put(
    '/api/games/:slug/landing/campaigns',
    { bodyLimit: 1024, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const slug = slugSchema.safeParse((request.params as { slug: string }).slug);
      const user = request.user;
      if (
        !slug.success ||
        !user ||
        request.authMethod !== 'session' ||
        user.tier === 'blocked' ||
        user.uid.startsWith('bot:') ||
        !(await canActOnSlug(store, slug.data, user.uid, 'publish')) ||
        !(await store.getLandingPagesConfig())?.pages[slug.data]
      )
        return reply.code(403).send({ error: 'not allowed' });
      const checked = campaign.safeParse(request.body);
      if (!checked.success) return reply.code(400).send({ error: 'invalid campaign' });
      const list = await store.landingStats.configure(slug.data, checked.data.action, checked.data.tags);
      return list ? reply.send({ registered: list }) : reply.code(409).send({ error: 'campaign limit' });
    },
  );
  app.get(
    '/api/games/:slug/landing/stats',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const slug = slugSchema.safeParse((request.params as { slug: string }).slug);
      const user = request.user;
      if (
        !slug.success ||
        !user ||
        user.tier === 'blocked' ||
        !(await canActOnSlug(store, slug.data, user.uid, 'read'))
      )
        return reply.code(404).send({ error: 'not_found' });
      const query = z
        .object({ days: z.enum(['1', '7', '30']).default('7') })
        .strict()
        .safeParse(request.query);
      if (!query.success) return reply.code(400).send({ error: 'invalid period' });
      const days = query.data.days;
      const [report, registered] = await Promise.all([
        store.landingStats.report(slug.data, days === '1' ? 1 : days === '7' ? 7 : 30, now()),
        store.landingStats.campaigns(slug.data),
      ]);
      return reply.send({ ...report, registered });
    },
  );
  return tickets.issue;
}
