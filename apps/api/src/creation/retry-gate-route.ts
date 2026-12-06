import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { canActOnSubmissionOrSlug } from '../platform/game-access-permissions.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { InvalidTokenError, verifyToken } from '../platform/submission-token.js';
import { canTransition, isTerminal, resolveJobState } from './job-state.js';

export interface RetryGateRouteOptions {
  store: Store | undefined;
  gamesStore: GamesStore | undefined;
  submissionTokenSecret: string | undefined;
  now: () => number;
  checkUserAccess: (request: FastifyRequest, reply: FastifyReply) => boolean;
  invalidateStatusCache: (jobId: number) => void;
  gateTrigger:
    | ((input: {
        jobId: number;
        slug: string;
        version: string;
        mode?: 'health' | 'preview' | 'proposal';
      }) => Promise<{ buildId?: string; accepted?: boolean } | void> | void)
    | undefined;
}

const RetryGateBodySchema = z
  .object({
    version: z.string().trim().min(1).max(128).optional(),
  })
  .optional();

function roundCandidates(record: SubmissionRecord): string[] {
  return [record.deliveredVersion, record.previewVersion].filter(
    (value, index, all): value is string => Boolean(value) && all.indexOf(value) === index,
  );
}

async function resolveCrashedCandidate(
  gamesStore: GamesStore,
  record: SubmissionRecord,
  requestedVersion: string | undefined,
): Promise<{ version: string; manifest: VersionManifest } | null> {
  const slug = record.slug;
  if (!slug) return null;
  const roundGeneration = record.roundGeneration ?? 1;

  if (requestedVersion) {
    const manifest = await gamesStore.getManifest(slug, requestedVersion);
    if (!manifest) return null;
    if (manifest.jobId !== undefined && manifest.jobId !== record.jobId) return null;
    if ((manifest.roundGeneration ?? 1) !== roundGeneration) return null;
    return { version: requestedVersion, manifest };
  }

  let latest: { version: string; manifest: VersionManifest } | null = null;
  for (const version of roundCandidates(record)) {
    const manifest = await gamesStore.getManifest(slug, version);
    if (!manifest || (manifest.roundGeneration ?? 1) !== roundGeneration) continue;
    if (manifest.jobId !== undefined && manifest.jobId !== record.jobId) continue;
    if (!latest || Date.parse(manifest.createdAt) > Date.parse(latest.manifest.createdAt)) {
      latest = { version, manifest };
    }
  }
  return latest;
}

// Re-runs verification on a crashed build without redelivery.
export function registerRetryGateRoute(app: FastifyInstance, options: RetryGateRouteOptions): void {
  const { store, gamesStore, submissionTokenSecret, now, checkUserAccess, invalidateStatusCache, gateTrigger } =
    options;

  app.post(
    '/api/submissions/:token/retry-gate',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!submissionTokenSecret) {
        return reply.status(503).send({ error: 'submissions are not configured' });
      }
      if (!checkUserAccess(request, reply)) return reply;
      if (!store || !gamesStore || !gamesStore.clearGateCrash || !gateTrigger) {
        return reply.status(503).send({ error: 'store_unavailable' });
      }

      const token = z.string().parse((request.params as { token?: string }).token);
      let jobId: number;
      try {
        jobId = verifyToken(token, submissionTokenSecret);
      } catch (error) {
        if (error instanceof InvalidTokenError) {
          return reply.status(400).send({ error: 'invalid submission token' });
        }
        throw error;
      }

      const parsedBody = RetryGateBodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.status(400).send({ error: 'invalid request' });
      }

      const record = await store.getSubmission(jobId);
      if (!record || !(await canActOnSubmissionOrSlug(store, record, request.user!.uid, 'edit'))) {
        return reply.status(403).send({ error: 'only the creator can retry verification' });
      }
      if (!record.slug) {
        return reply.status(409).send({ error: 'no_version' });
      }

      const currentState = resolveJobState(record);
      if (currentState && isTerminal(currentState)) {
        return reply.status(409).send({ error: 'round_closed' });
      }

      const resolved = await resolveCrashedCandidate(gamesStore, record, parsedBody.data?.version);
      if (!resolved) {
        return reply.status(404).send({ error: 'version_not_found' });
      }

      const { version, manifest } = resolved;
      if (manifest.gate || manifest.previewGate) {
        return reply.status(409).send({ error: 'already_verified' });
      }
      if (!manifest.gateCrash) {
        return reply.status(409).send({ error: 'not_crashed' });
      }

      const isPreview = manifest.deliveryMode === 'preview';
      if (!isPreview && !(await canActOnSubmissionOrSlug(store, record, request.user!.uid, 'publish'))) {
        return reply.status(403).send({ error: 'only the creator can retry publish verification' });
      }

      const previousCrash = manifest.gateCrash;
      const cleared = await gamesStore.clearGateCrash(record.slug, version);
      if (!cleared) {
        return reply.status(409).send({ error: 'not_crashed' });
      }

      const mode =
        manifest.deliveryMode === 'preview' || manifest.deliveryMode === 'proposal' ? manifest.deliveryMode : undefined;
      let gate: { buildId?: string; accepted?: boolean } | void;
      try {
        gate = await gateTrigger({ jobId, slug: record.slug, version, ...(mode ? { mode } : {}) });
      } catch (error) {
        request.log.error({ err: error, jobId, slug: record.slug, version }, 'manual gate retry trigger failed');
        await gamesStore.putGateCrash?.(record.slug, version, previousCrash).catch(() => {});
        return reply.status(503).send({ error: 'gate_unavailable' });
      }

      const buildId = gate && typeof gate === 'object' && typeof gate.buildId === 'string' ? gate.buildId : undefined;
      const accepted = Boolean(buildId || (gate && typeof gate === 'object' && gate.accepted === true));
      if (!accepted) {
        await gamesStore.putGateCrash?.(record.slug, version, previousCrash).catch(() => {});
        return reply.status(503).send({ error: 'gate_unavailable' });
      }

      const at = new Date(now()).toISOString();
      if (buildId) {
        await store
          .recordJobCost(jobId, { kind: 'gate_run', at, by: 'cloud-build', ref: buildId, version })
          .catch((error: unknown) => {
            request.log.warn({ err: error, jobId, buildId }, 'could not record manual gate retry cost');
          });
      }

      const targetState = isPreview ? 'building' : 'submitted';
      if (currentState && currentState !== targetState && canTransition(currentState, targetState)) {
        await store.recordJobTransition(
          jobId,
          { to: targetState, at, by: 'creator', reason: 'gate_retried' },
          { roundGeneration: record.roundGeneration ?? 1 },
        );
      }

      invalidateStatusCache(jobId);
      return reply.send({ ok: true, version, ...(buildId ? { buildId } : {}) });
    },
  );
}
