import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { GamesStore } from '../delivery/games-store.js';
import { canActOnSlug } from '../platform/game-access-permissions.js';
import type { Store } from '../platform/store.js';
import { listOwnVersions } from './delivery-base.js';
import { historyMetadata } from './version-history-metadata.js';
import { createHistoryReadBudget, readHistoryFiles } from './version-history-reader.js';
import { deliveryPathRefusal, isBinarySourcePath } from '@gamedevpl/contract';

const SlugParams = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/),
});

const VersionParams = SlugParams.extend({
  version: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/),
});
const HistoryQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(100),
  cursor: VersionParams.shape.version.optional(),
});
const TreeQuery = z.object({
  path: z
    .string()
    .max(512)
    .refine((path) => !deliveryPathRefusal(path))
    .optional(),
});

export interface CreatorVersionRoutesOptions {
  store: Store;
  gamesStore?: GamesStore;
}

async function requireOwner(store: Store, uid: string | undefined, slug: string): Promise<'auth' | 'missing' | 'ok'> {
  if (!uid) return 'auth';
  return (await canActOnSlug(store, slug, uid, 'read')) ? 'ok' : 'missing';
}

export async function registerCreatorVersionRoutes(
  app: FastifyInstance,
  options: CreatorVersionRoutesOptions,
): Promise<void> {
  const { store, gamesStore } = options;
  const acquireRead = createHistoryReadBudget();

  app.get<{ Params: { slug: string } }>('/api/me/studio/games/:slug/versions', async (request, reply) => {
    if (!request.user) return reply.status(401).send({ error: 'authentication required' });
    if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });
    const parsed = SlugParams.safeParse(request.params);
    if (!parsed.success) return reply.status(400).send({ error: 'invalid slug' });
    const query = HistoryQuery.safeParse(request.query);
    if (!query.success) return reply.status(400).send({ error: 'invalid history limit or cursor' });
    if (!gamesStore?.listVersions) return reply.status(503).send({ error: 'games store is not configured' });
    const owned = await requireOwner(store, request.user.uid, parsed.data.slug);
    if (owned !== 'ok') return reply.status(404).send({ error: 'no such game' });
    const rows = await listOwnVersions(gamesStore, parsed.data.slug, {
      limit: query.data.limit + 1,
      before: query.data.cursor,
    });
    const versions = rows.slice(0, query.data.limit);
    const hasMore = rows.length > query.data.limit;
    return reply.send({
      slug: parsed.data.slug,
      versions: versions.map(historyMetadata),
      hasMore,
      nextCursor: hasMore ? versions.at(-1)!.version : null,
    });
  });

  app.get<{ Params: { slug: string; version: string } }>(
    '/api/me/studio/games/:slug/versions/:version/tree',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (request, reply) => {
      if (!request.user) return reply.status(401).send({ error: 'authentication required' });
      if (request.user.tier === 'blocked') return reply.status(403).send({ error: 'account is blocked' });
      const parsed = VersionParams.safeParse(request.params);
      if (!parsed.success) return reply.status(400).send({ error: 'invalid slug or version' });
      const query = TreeQuery.safeParse(request.query);
      if (!query.success) return reply.status(400).send({ error: 'invalid source path' });
      if (!gamesStore) return reply.status(503).send({ error: 'games store is not configured' });
      const owned = await requireOwner(store, request.user.uid, parsed.data.slug);
      if (owned !== 'ok') return reply.status(404).send({ error: 'no such game' });
      const manifest = await gamesStore.getManifest(parsed.data.slug, parsed.data.version);
      if (!manifest) return reply.status(404).send({ error: 'no such version' });
      const readsDone = acquireRead(reply);
      if (!readsDone) {
        return reply.header('Retry-After', '1').status(429).send({ error: 'version reads are busy; retry shortly' });
      }
      try {
        const files = await readHistoryFiles(
          gamesStore,
          parsed.data.slug,
          parsed.data.version,
          manifest.sourceFiles.filter((path) => !query.data.path || path === query.data.path),
        );
        const missing = files.filter((file) => file.content === null).map((file) => file.path);
        if (missing.length > 0) {
          request.log.error(
            { slug: parsed.data.slug, version: parsed.data.version, missing },
            'version tree missing files',
          );
          return reply.status(502).send({ error: 'the delivered version could not be read back' });
        }
        return reply.send({
          slug: parsed.data.slug,
          version: parsed.data.version,
          metadata: historyMetadata(manifest),
          files: files.map((file) => ({ ...file, ...(isBinarySourcePath(file.path) ? { encoding: 'base64' } : {}) })),
        });
      } finally {
        readsDone();
      }
    },
  );
}
