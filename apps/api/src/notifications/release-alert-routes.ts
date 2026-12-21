import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { STORE_RELEASES } from '@gamedevpl/contract';
import type { Store } from '../platform/store.js';
import type { GoogleAuthVerifier } from '../platform/auth.js';
import type { AppleAuthVerifier } from '../platform/apple-auth.js';
import { resolveAppleAccount, verifiedAppleContactEmail } from '../platform/apple-account.js';
import { releaseKey } from '../store/slices/release-alerts.js';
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
    return { uid: resolved.uid, email: resolved.linkedTo?.email ?? verifiedAppleContactEmail(payload) };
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
    const targets = STORE_RELEASES.filter((t) => t.slug === slug);
    if (!targets.length || !(await options.available(slug))) return reply.code(404).send({ error: 'not available' });
    const matches = await Promise.all(
      targets.map(async (target) => {
        const key = releaseKey(target);
        const pending = await store.releaseAlerts.get(key, user.uid);
        return pending && !(await store.releaseAlerts.hasLaunched(key)) ? target.store : null;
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
      const target = STORE_RELEASES.find((t) => t.slug === slug && t.store === market);
      if (!target) return reply.code(404).send({ error: 'not available' });
      if (request.user?.tier === 'blocked') return reply.code(403).send({ error: 'blocked' });
      const identity = proof ? await identify(options, proof).catch(() => null) : request.user;
      if (!identity) return reply.code(401).send({ error: 'verification required' });
      const { uid } = identity;
      const user = proof ? await store.getUser(uid) : request.user;
      if (uid.startsWith('bot:') || user?.tier === 'blocked' || (await store.getAccountErasure(uid)))
        return reply.code(403).send({ error: 'blocked' });
      const key = releaseKey(target);
      if (action === 'cancel') {
        await store.releaseAlerts.cancel(key, uid);
        return reply.send({ saved: false });
      }
      if ((await store.releaseAlerts.hasLaunched(key)) || !(await options.available(slug)))
        return reply.code(404).send({ error: 'not available' });
      const contact = identity.email?.trim();
      const address =
        options.emailEnabled && !user?.emailUnsubscribedAt && contact && z.email().safeParse(contact).success
          ? contact
          : null;
      const vapidKey = options.vapidKey || null;
      if (action === 'status') {
        const existing = await store.releaseAlerts.get(key, uid);
        return reply.send({ saved: !!existing, canEmail: !!address, vapidKey });
      }
      if ((email && !address) || (push && !vapidKey) || (!push && !email))
        return reply.code(400).send({ error: 'no available channel' });
      const saved = await store.releaseAlerts.save(
        key,
        uid,
        { locale, email: email ? address : null, push: push ?? null },
        options.now(),
      );
      if (!saved) return reply.code(403).send({ error: 'blocked' });
      return reply.send({ saved: true, email: !!saved.email, push: !!saved.push });
    },
  );
}
