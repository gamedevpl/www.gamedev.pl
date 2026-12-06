import type { FastifyInstance } from 'fastify';
import type { GamesStore } from '../delivery/games-store.js';
import { isAdminSession } from '../platform/admin-session.js';
import type { Store } from '../platform/store.js';
import { regateJobVersion, type JobGateTrigger } from './job-admin-regate.js';
import { loadJobTimeline } from './job-admin-timeline.js';

// Operator job verbs beside publish: per-job regate and the timeline read.
export function registerJobOpsRoutes(
  app: FastifyInstance,
  options: {
    store?: Store;
    adminUids?: Set<string>;
    gamesStore?: GamesStore;
    gateTrigger?: JobGateTrigger;
    now?: () => number;
  },
): void {
  const { store, adminUids, gamesStore, gateTrigger } = options;
  const now = options.now ?? Date.now;

  app.post<{ Params: { jobId: string }; Body: { version?: string; reason?: string } }>(
    '/api/admin/jobs/:jobId/regate',
    async (request, reply) => {
      if (!isAdminSession(request, adminUids)) return reply.code(404).send({ error: 'not_found' });
      if (!store || !gamesStore || !gateTrigger) return reply.code(503).send({ error: 'gate_unavailable' });
      const jobId = Number(request.params.jobId);
      if (!Number.isInteger(jobId)) return reply.code(400).send({ error: 'invalid_job' });
      const result = await regateJobVersion(
        { store, gamesStore, gateTrigger, now, log: request.log },
        jobId,
        request.user?.uid ?? 'unknown',
        request.body,
      );
      return reply.code(result.status).send(result.body);
    },
  );

  app.get<{ Params: { jobId: string } }>('/api/admin/jobs/:jobId/timeline', async (request, reply) => {
    if (!isAdminSession(request, adminUids)) return reply.code(404).send({ error: 'not_found' });
    if (!store || !gamesStore) return reply.code(503).send({ error: 'store_unavailable' });
    const jobId = Number(request.params.jobId);
    if (!Number.isInteger(jobId)) return reply.code(400).send({ error: 'invalid_job' });
    const timeline = await loadJobTimeline(store, gamesStore, jobId);
    return reply.code(timeline.status).send(timeline.body);
  });
}
