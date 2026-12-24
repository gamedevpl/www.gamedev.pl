import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ALL_RELEASE_STORES, releaseMarkets } from '@gamedevpl/contract';
import type { Store } from '../platform/store.js';
import type { GoogleAuthVerifier } from '../platform/auth.js';
import type { AppleAuthVerifier } from '../platform/apple-auth.js';
import { resolveAppleAccount, verifiedAppleContactEmail } from '../platform/apple-account.js';
import { releaseKey, releaseTarget, reminderLifetime } from '../store/slices/release-alerts.js';
import { SubscribeSchema } from './push-routes.js';

const proofSchema = z.object({ provider: z.enum(['google', 'apple']), idToken: z.string().min(1).max(8192) }).strict();
const requestSchema = z
  .object({
    slug: z.string().max(64),
    store: z.string().max(24),
    proof: proofSchema.optional(),
    action: z.enum(['status', 'subscribe', 'cancel']),
    locale: z.enum(['pl', 'en']),
    email: z.boolean().optional(),
    push: SubscribeSchema.shape.subscription
      .extend({
        keys: z.object({
          p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
          auth: z.string().regex(/^[A-Za-z0-9_-]{22}(?:==)?$/),
        }),
      })
      .optional(),
  })
  .strict();

interface Options {
  store: Store;
  google?: GoogleAuthVerifier;
  apple?: AppleAuthVerifier;
  available: (slug: string) => Promise<boolean>;
  vapidKey?: string;
  emailEnabled: boolean;
  now: () => number;
}

// Verifying contact never creates a session, links accounts or joins the beta.
async function identify(options: Options, proof: z.infer<typeof proofSchema>) {
  if (proof.provider === 'apple' && options.apple) {
    const payload = await options.apple.verifyIdToken(proof.idToken);
    const resolved = await resolveAppleAccount(options.store, payload);
    return {
      uid: resolved.uid,
      email: resolved.linkedTo
        ? resolved.linkedTo.emailVerified
          ? resolved.linkedTo.email
          : undefined
        : verifiedAppleContactEmail(payload),
    };
  }
  if (proof.provider === 'google' && options.google) {
    const token = await options.google.verifyIdToken(proof.idToken);
    return { uid: 'g:' + token.sub, email: token.emailVerified ? token.email : undefined };
  }
  return null;
}

export function registerReleaseAlerts(app: FastifyInstance, options: Options) {
  const { store } = options;
  app.get('/api/me/games/:slug/release-alerts', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const { slug } = request.params as { slug: string };
    const user = request.user;
    if (!user) return reply.code(401).send({ error: 'verification required' });
    if (user.tier === 'blocked' || user.uid.startsWith('bot:') || (await store.getAccountErasure(user.uid)))
      return reply.code(403).send({ error: 'blocked' });
    const targets = releaseMarkets.flatMap((market) => releaseTarget(slug + '.' + market) ?? []);
    if (!targets.length || !(await options.available(slug))) return reply.code(404).send({ error: 'not available' });
    const matches = await Promise.all(
      targets.map(async (target) => {
        const key = releaseKey(target);
        const pending = await store.releaseAlerts.get(key, user.uid);
        return pending &&
          pending.created > options.now() - reminderLifetime &&
          !(await store.releaseAlerts.hasLaunched(key))
          ? target.store
          : null;
      }),
    );
    return reply.send({ saved: matches.filter((market) => market !== null) });
  });

  app.post(
    '/api/auth/release-alert',
    { bodyLimit: 16_384, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const parse = requestSchema.safeParse(request.body);
      if (!parse.success) return reply.code(400).send({ error: 'invalid request' });
      const { slug, store: market, proof, action, locale, push, email } = parse.data;
      const all = market === ALL_RELEASE_STORES;
      const targets = (all ? releaseMarkets : [market]).flatMap((name) => {
        const target = releaseTarget(slug + '.' + name);
        return target && target.slug === slug && target.store === name ? target : [];
      });
      if (!targets.length) return reply.code(404).send({ error: 'not available' });
      if (request.user?.tier === 'blocked') return reply.code(403).send({ error: 'blocked' });
      const identity = proof ? await identify(options, proof).catch(() => null) : request.user;
      if (!identity) return reply.code(401).send({ error: 'verification required' });
      const { uid } = identity;
      const user = proof ? await store.getUser(uid) : request.user;
      if (uid.startsWith('bot:') || user?.tier === 'blocked' || (await store.getAccountErasure(uid)))
        return reply.code(403).send({ error: 'blocked' });
      if (action === 'cancel') {
        await Promise.all(targets.map((target) => store.releaseAlerts.cancel(releaseKey(target), uid)));
        return reply.send({ saved: false, ...(all ? { stores: [] } : {}) });
      }
      const listed = await Promise.all(
        targets.map(async (target) => {
          const key = releaseKey(target);
          const { mode } = await store.releaseAlerts.listing(key);
          return { key, market: target.store, mode: (await store.releaseAlerts.hasLaunched(key)) ? null : mode };
        }),
      );
      const upcoming = listed.filter((row) => row.mode === 'upcoming');
      const closed = !upcoming.length;
      // A closed listing can still show a reminder that waits for delivery.
      const rows = closed && action === 'status' ? listed.filter((row) => row.mode === 'available') : upcoming;
      if (!rows.length || !(await options.available(slug))) return reply.code(404).send({ error: 'not available' });
      const contact = proof || user?.emailVerified ? identity.email?.trim() : undefined;
      const address =
        options.emailEnabled && !user?.emailUnsubscribedAt && contact && z.email().safeParse(contact).success
          ? contact
          : null;
      const vapidKey = options.vapidKey || null;
      if (action === 'status') {
        const pending = await Promise.all(rows.map((row) => store.releaseAlerts.get(row.key, uid)));
        const saved = rows.filter((_, i) => (pending[i]?.created ?? 0) > options.now() - reminderLifetime);
        return reply.send({
          saved: saved.length === rows.length,
          ...(all ? { stores: saved.map((row) => row.market) } : {}),
          ...(closed ? { closed: true } : {}),
          canEmail: !!address,
          vapidKey,
          ...(!proof && user?.email && !user.emailVerified ? { verifyEmail: true } : {}),
        });
      }
      if ((email && !address) || (push && !vapidKey) || (!push && !email))
        return reply.code(400).send({ error: 'no available channel' });
      const contactChoice = { locale, email: email ? address : null, push: push ?? null };
      const results = await Promise.all(
        rows.map((row) => store.releaseAlerts.save(row.key, uid, contactChoice, options.now())),
      );
      // A store that closed meanwhile is left out; the others stay saved.
      const saved = results.filter((row) => row !== null);
      if (!saved.length) return reply.code(403).send({ error: 'blocked' });
      return reply.send({
        saved: true,
        ...(all ? { stores: rows.filter((_, i) => results[i]).map((row) => row.market) } : {}),
        email: saved.some((row) => row.email),
        push: saved.some((row) => row.push),
      });
    },
  );
}
