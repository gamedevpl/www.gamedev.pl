import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isAdminSession } from '../platform/admin-session.js';
import { profileBylineName, toPublicCreatorProfile } from '../platform/creator-profile.js';
import { ownsGame, resolveGameAccess } from '../platform/game-access-resolve.js';
import type { Store } from '../platform/store.js';
import type { AdminGameRoutesOptions } from './admin-game-routes.js';
import type { CatalogGameEntry } from './github-client.js';

// A standalone release has no rounds, so its owner comes from GameAccess.
export async function creditReleases(
  store: Store | undefined,
  entries: CatalogGameEntry[],
): Promise<CatalogGameEntry[]> {
  if (!store || !entries.some((entry) => entry.standalone)) return entries;
  return Promise.all(
    entries.map(async (entry) => {
      if (!entry.standalone) return entry;
      try {
        const { owner } = await resolveGameAccess(store, entry.slug);
        const user = owner.kind === 'creator' ? await store.getUser(owner.uid) : null;
        const profile = user ? toPublicCreatorProfile(user) : null;
        if (!profile) return entry;
        return { ...entry, submittedBy: profileBylineName(profile), creatorHandle: profile.handle };
      } catch {
        // The game must stay listed when its byline cannot be read.
        return entry;
      }
    }),
  );
}

const paramsSchema = z.object({ slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) });
const bodySchema = z.strictObject({ handle: z.string().trim().min(1).max(32) });

// Gives an unowned standalone release its first owner; transfers do the rest.
export function registerReleaseOwnerRoute(app: FastifyInstance, options: AdminGameRoutesOptions): void {
  const { store, adminUids, now, readCatalogFresh, invalidatePublishedGameCaches } = options;
  app.post('/api/admin/games/:slug/release-owner', async (request, reply) => {
    if (!isAdminSession(request, adminUids)) return reply.status(404).send({ error: 'not_found' });
    if (!store) return reply.status(503).send({ error: 'store_unavailable' });
    const params = paramsSchema.safeParse(request.params);
    const body = bodySchema.safeParse(request.body);
    if (!params.success || !body.success) return reply.status(400).send({ error: 'invalid_request' });
    const { slug } = params.data;

    const entries = await readCatalogFresh?.().catch(() => null);
    if (!entries) return reply.status(503).send({ error: 'catalog_unavailable' });
    if (!entries.some((entry) => entry.slug === slug && entry.standalone)) {
      return reply.status(409).send({ error: 'not_a_standalone_release' });
    }
    const user = await store.getUserByHandle(body.data.handle);
    if (!user || user.tier === 'blocked') return reply.status(404).send({ error: 'creator_not_found' });

    // A game with rounds already derives its owner from them.
    const access = await resolveGameAccess(store, slug);
    if (ownsGame(access, user.uid)) return reply.send({ ok: true, slug, handle: user.handle, created: false });
    if (access.source === 'canonical' || (await store.listSubmissionsBySlug(slug)).length > 0) {
      return reply.status(409).send({ error: 'already_owned' });
    }
    const at = new Date(now()).toISOString();
    const record = await store.ensureGameAccess(slug, user.uid, at, at);
    // Another owner or an erasure can win the race.
    if (record?.ownerUid !== user.uid) return reply.status(409).send({ error: 'already_owned' });
    invalidatePublishedGameCaches(slug);
    await readCatalogFresh?.().catch(() => undefined);
    request.log.info({ slug }, 'standalone release owner recorded');
    return reply.send({ ok: true, slug, handle: user.handle, created: true });
  });
}
