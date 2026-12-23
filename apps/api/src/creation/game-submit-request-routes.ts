import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { viewerRoleOnGame } from '../platform/game-access-permissions.js';
import { resolveGameAccess } from '../platform/game-access-resolve.js';
import { isCanonicalSlug } from '../platform/slug-policy.js';
import {
  describeParticipant,
  gameTitle,
  requireUser,
  type GameEditorInviteRoutesOptions,
} from './game-editor-invite-routes.js';

const SlugParams = z.object({ slug: z.string().max(61).refine(isCanonicalSlug) });

// Editors cannot publish; this tells the owner the draft is ready.
export async function registerGameSubmitRequestRoutes(
  app: FastifyInstance,
  options: Pick<GameEditorInviteRoutesOptions, 'store' | 'notifyShare'>,
): Promise<void> {
  const { store, notifyShare } = options;
  app.post(
    '/api/me/studio/games/:slug/submit-request',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!requireUser(request, reply)) return reply;
      const params = SlugParams.safeParse(request.params);
      if (!params.success) return reply.status(400).send({ error: 'invalid slug' });
      const { slug } = params.data;
      const uid = request.user!.uid;
      const access = await resolveGameAccess(store, slug);
      if (viewerRoleOnGame(access, uid) !== 'editor') return reply.status(403).send({ error: 'not_editor' });
      if (access.owner.kind !== 'creator' || !notifyShare) return reply.status(409).send({ error: 'no_owner' });
      try {
        await notifyShare({
          type: 'share.submit_requested',
          uid: access.owner.uid,
          slug,
          gameTitle: await gameTitle(store, slug),
          actorName: await describeParticipant(store, uid),
        });
      } catch (err) {
        // The notice is the whole effect, so a failure must show.
        request.log.error({ err, slug }, 'submit request notice failed');
        return reply.status(502).send({ error: 'notify_failed' });
      }
      return reply.send({ ok: true });
    },
  );
}
