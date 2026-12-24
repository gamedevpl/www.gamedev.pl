import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { canActOnSubmissionOrSlug } from '../platform/game-access-permissions.js';
import { parseGameMedia } from '../platform/game-media.js';
import { isRateLimited } from '../platform/ip-rate-limit.js';
import { InvalidTokenError, verifyToken } from '../platform/submission-token.js';
import type { CreatorMediaRoutesOptions } from './creator-media.js';

const ParamsSchema = z.object({
  token: z.string(),
  version: z.string().regex(/^[A-Za-z0-9-]{1,80}$/),
  file: z.string().regex(/^[a-z0-9][a-z0-9-]*\.png$/),
});

// Shows a draft's team the frames our check captured.
export async function registerGateFrameRoute(app: FastifyInstance, options: CreatorMediaRoutesOptions): Promise<void> {
  const { store, gamesStore, now, submissionTokenSecret, checkUserAccess, mediaByIp } = options;
  const { maxMediaPerWindow, mediaRateLimitWindowMs } = options;

  app.get(
    '/api/submissions/:token/gate-frame/:version/:file',
    { config: { rateLimit: { max: maxMediaPerWindow, timeWindow: mediaRateLimitWindowMs } } },
    async (request, reply) => {
      if (!submissionTokenSecret || !store || !gamesStore) {
        return reply.status(503).send({ error: 'submissions are not configured' });
      }
      if (!checkUserAccess(request, reply)) return reply;
      const notFound = () => reply.status(404).send({ error: 'media not found' });
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) return notFound();
      if (isRateLimited(mediaByIp, request.clientIp, now(), maxMediaPerWindow, mediaRateLimitWindowMs)) {
        return reply.status(429).send({ error: 'too many game requests, please try again later' });
      }

      const { token, version, file } = params.data;
      let jobId: number;
      try {
        jobId = verifyToken(token, submissionTokenSecret);
      } catch (error) {
        if (error instanceof InvalidTokenError) {
          return reply.status(400).send({ error: 'invalid submission token' });
        }
        throw error;
      }

      // The token names a job, never who is asking.
      const record = await store.getSubmission(jobId);
      if (!record?.slug || !(await canActOnSubmissionOrSlug(store, record, request.user!.uid, 'read'))) {
        return notFound();
      }

      try {
        const manifest = await gamesStore.getManifest(record.slug, version);
        if (!manifest?.jobId) return notFound();
        // A slug can change hands; the round must still hold it.
        if (manifest.jobId !== jobId && (await store.getSubmission(manifest.jobId))?.slug !== record.slug) {
          return notFound();
        }
        const metadata = await gamesStore.getDerivedArtifact(record.slug, version, 'media/metadata.json');
        const media = parseGameMedia(metadata?.toString('utf8') ?? null);
        if (!media?.screenshots.some((shot) => shot.file === file)) return notFound();
        const body = await gamesStore.getDerivedArtifact(record.slug, version, `media/${file}`);
        if (!body) return notFound();
        // Drafts are private, so shared caches must not keep them.
        return reply.header('Cache-Control', 'private, max-age=86400').type('image/png').send(body);
      } catch (error) {
        request.log.error({ err: error }, 'failed to serve gate frame');
        return reply.status(502).send({ error: 'failed to load game media' });
      }
    },
  );
}
