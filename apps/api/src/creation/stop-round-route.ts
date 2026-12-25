import {
  CREATOR_STOP_REASON,
  type RoundStopRefusal,
  type RoundStopRefusalResponse,
  type RoundStopResponse,
} from '@gamedevpl/contract';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import { canActOnSubmissionOrSlug } from '../platform/game-access-permissions.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { InvalidTokenError, verifyToken } from '../platform/submission-token.js';
import type { BuilderKind } from './builder.js';
import { isActiveBuildRound, resolveJobState, type JobState, type JobTransition } from './job-state.js';

export interface StopRoundRouteOptions {
  store: Store | undefined;
  submissionTokenSecret: string | undefined;
  now: () => number;
  checkUserAccess: (request: FastifyRequest, reply: FastifyReply) => boolean;
  builderOf: (record: SubmissionRecord | null | undefined) => BuilderKind;
  backendForRecord: ((record: SubmissionRecord) => Promise<AgentBackend | undefined>) | undefined;
  invalidateStatusCache: (jobId: number) => void;
}

// States where a live platform session is the one doing the work.
const STOPPABLE: ReadonlySet<JobState> = new Set<JobState>(['building', 'needs_changes']);

const REFUSAL_BY_STATE: Partial<Record<JobState, RoundStopRefusal>> = {
  queued: 'round_starting',
  dispatched: 'round_starting',
  submitted: 'gate_pending',
  publishing: 'publishing',
};

function lastStop(record: SubmissionRecord): JobTransition | undefined {
  const last = record.transitions?.at(-1);
  return record.state === 'needs_changes' && last?.reason === CREATOR_STOP_REASON ? last : undefined;
}

function stoppedBody(record: SubmissionRecord, stop: JobTransition): RoundStopResponse {
  const keptVersion = record.previewVersion ?? record.deliveredVersion;
  return {
    ok: true,
    stopped: true,
    state: 'needs_changes',
    builder: 'platform',
    roundBudget: 'used',
    roundGeneration: record.roundGeneration ?? 1,
    stoppedAt: stop.at,
    ...(keptVersion ? { keptVersion } : {}),
  };
}

// Creator stops the platform builder; delivered work stays, nothing reopens.
export function registerStopRoundRoute(app: FastifyInstance, options: StopRoundRouteOptions): void {
  const { store, submissionTokenSecret, now, checkUserAccess, builderOf, backendForRecord } = options;
  const refuse = (reply: FastifyReply, body: RoundStopRefusalResponse) => reply.status(409).send(body);

  app.post(
    '/api/submissions/:token/stop',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!submissionTokenSecret) {
        return reply.status(503).send({ error: 'submissions are not configured' });
      }
      if (!checkUserAccess(request, reply)) return reply;
      if (!store) return reply.status(503).send({ error: 'submissions are not configured' });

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

      const record = await store.getSubmission(jobId);
      if (!record || !(await canActOnSubmissionOrSlug(store, record, request.user!.uid, 'build'))) {
        return reply.status(403).send({ error: 'only the creator can stop this build' });
      }

      // A repeat answers like the first stop did.
      const previous = lastStop(record);
      if (previous && builderOf(record) === 'platform') return reply.send(stoppedBody(record, previous));

      const state = resolveJobState(record) ?? 'queued';
      if (record.abandonedAt || !isActiveBuildRound({ state, transitions: record.transitions })) {
        return refuse(reply, { error: 'no_running_round', state });
      }
      const builder = builderOf(record);
      if (builder !== 'platform') return refuse(reply, { error: 'not_platform_round', state, builder });
      const refusedForState = REFUSAL_BY_STATE[state];
      if (refusedForState || !STOPPABLE.has(state)) {
        return refuse(reply, { error: refusedForState ?? 'no_running_round', state });
      }
      if (record.builderHandoff) return refuse(reply, { error: 'builder_handoff_in_progress', state });

      // Closing transition: bumps the generation, so the session's token dies.
      const transition: JobTransition = {
        to: 'needs_changes',
        at: new Date(now()).toISOString(),
        by: 'creator',
        reason: CREATOR_STOP_REASON,
      };
      const generation = record.roundGeneration ?? 1;
      const recorded = await store.recordJobTransition(jobId, transition, { state, roundGeneration: generation });
      const fresh = (await store.getSubmission(jobId)) ?? record;
      if (!recorded) {
        // A concurrent stop already won; anything else moved the round.
        const raced = lastStop(fresh);
        if (raced) return reply.send(stoppedBody(fresh, raced));
        return refuse(reply, { error: 'round_changed', state: resolveJobState(fresh) ?? state });
      }

      // Enforce where the backend can; the dead token covers the rest.
      const ref = record.dispatch?.refs.at(-1);
      const backend = ref ? await backendForRecord?.(record) : undefined;
      if (backend && ref) {
        try {
          await backend.cancel(ref, record.dispatch?.credentialRefs?.[ref]);
        } catch (error) {
          request.log.error({ err: error, jobId }, 'agent cancel failed on creator stop; round closed regardless');
        }
      }
      // The creator asked for this; no needs-changes notice.
      await store.setSubmissionNotifiedStatus(jobId, 'needs_changes').catch(() => {});
      options.invalidateStatusCache(jobId);
      return reply.send(stoppedBody(fresh, transition));
    },
  );
}
