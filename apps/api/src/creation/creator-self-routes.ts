import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isSubmissionInFlight, type CreatorQuota, type DailyAllowance } from '@gamedevpl/contract';
import { collapseJobsToOwnerGames, pageOwnerGames } from './owner-games.js';
import { observeShelf } from './shelf-shadow.js';
import { mintToken } from '../platform/submission-token.js';
import type { ManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import { canActOnSlug } from '../platform/game-access-permissions.js';
import type { CreationLimits, Store } from '../platform/store.js';
import { readOwnerShelfRecords } from './studio-shelf-records.js';
import { shelfVerifySamplerFor } from './shelf-source.js';
import { shelfReadsFromDocument } from '../platform/shelf-reads-env.js';
import { dailyRefineQuotaFor } from './refine.js';
import { dailyOptionImageUserCapFor } from './creation-limits.js';

export interface CreatorSelfRoutesOptions {
  store?: Store;
  now: () => number;
  checkUserAccess: (request: FastifyRequest, reply: FastifyReply) => boolean;
  dailySubmissionQuota: number;
  dailyImprovementQuota: number;
  submissionTokenSecret?: string;
  managedAvailabilityGate?: ManagedAvailabilityGate | null;
}

// A creator's own read-only account state: quota and shelf.
export async function registerCreatorSelfRoutes(
  app: FastifyInstance,
  options: CreatorSelfRoutesOptions,
): Promise<void> {
  const {
    store,
    now,
    checkUserAccess,
    dailySubmissionQuota,
    dailyImprovementQuota,
    submissionTokenSecret,
    managedAvailabilityGate,
  } = options;
  // Per process: a restart re-verifies before it trusts the document.

  // What's left of today's allowance — never increments, just reads.
  app.get('/api/me/quota', async (request, reply) => {
    if (!checkUserAccess(request, reply)) {
      return reply;
    }
    const uid = request.user!.uid;
    const dateStr = new Date(now()).toISOString().slice(0, 10);
    const [usage, user, limits, platformBuilder] = await Promise.all([
      store?.getUsage(uid, dateStr),
      store?.getUser(uid),
      store ? readCreationLimits(store) : null,
      managedAvailabilityGate ? managedAvailabilityGate.peek(uid, dateStr) : undefined,
    ]);
    // Trusted accounts bypass every counter — report no ceiling.
    const trusted = user?.tier === 'trusted';
    const allowance = (used: number | undefined, limit: number): DailyAllowance => ({
      used: used ?? 0,
      limit: trusted ? null : limit,
    });
    const quota: CreatorQuota = {
      submissions: allowance(usage?.submissions, dailySubmissionQuota),
      improvements: allowance(usage?.improvements, dailyImprovementQuota),
      refines: allowance(usage?.refines, dailyRefineQuotaFor(uid)),
      optionImages: allowance(usage?.optionImages, dailyOptionImageUserCapFor(uid, limits)),
      ...(platformBuilder ? { platformBuilder } : {}),
    };
    return reply.send(quota);
  });

  app.get('/api/submissions/mine', async (request, reply) => {
    if (!submissionTokenSecret) {
      return reply.status(503).send({ error: 'submissions are not configured' });
    }
    if (!checkUserAccess(request, reply)) {
      return reply;
    }
    if (!store) {
      return reply.send({ submissions: [] });
    }

    // The document answers; sampled reads pay source and judge it against them.
    const records = await readOwnerShelfRecords(
      store,
      request.user!.uid,
      observeShelf({ store, log: request.log }, request.user!.uid),
      { fromDocument: shelfReadsFromDocument(), verify: shelfVerifySamplerFor(app) },
    );
    const { games: shelf, truncated, total } = pageOwnerGames(records, 'shelf');
    return reply.send({
      submissions: shelf.map(({ tip, catalogPublishedAt }) => ({
        token: mintToken(tip.jobId, submissionTokenSecret),
        title: tip.title,
        createdAt: tip.createdAt,
        // Last derived status, kept current by the two-minute sweep.

        // lastNotifiedStatus is the fallback for older records.
        lastKnownStatus: tip.lastStatus ?? tip.lastNotifiedStatus ?? null,
        // So a published card can offer Play without deriving the slug itself.
        slug: tip.slug ?? null,
        ...(tip.publishedAt ? { publishedAt: tip.publishedAt } : {}),
        ...(catalogPublishedAt ? { livePublishedAt: catalogPublishedAt } : {}),
      })),
      truncated,
      totalGames: total,
    });
  });

  // The header badge's number only -- reads open rounds, not the shelf.
  app.get('/api/submissions/mine/active-count', async (request, reply) => {
    if (!checkUserAccess(request, reply)) {
      return reply;
    }
    if (!store) {
      return reply.send({ active: 0 });
    }

    const uid = request.user!.uid;
    // A round on a game given away is not work in flight.
    const owned = await store.listOpenRoundsByOwner(uid);
    // Access is per slug, so only active tips need checking.
    const candidates = collapseJobsToOwnerGames(owned, 'shelf').filter(({ tip }) =>
      isSubmissionInFlight(tip.lastStatus ?? tip.lastNotifiedStatus),
    );
    const allowed = await Promise.all(
      candidates.map(({ tip }) => !tip.slug || canActOnSlug(store, tip.slug, uid, 'read')),
    );
    const active = allowed.filter(Boolean).length;
    return reply.send({ active });
  });
}

// An unreadable breaker falls back to defaults, as the gate does.
async function readCreationLimits(store: Store): Promise<CreationLimits | null> {
  try {
    return await store.getCreationLimits();
  } catch {
    return null;
  }
}
