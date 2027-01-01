// Points along the real create and resume paths.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createManagedAvailabilityGate } from '../agent-surface/managed-availability.js';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import type { GitHubClient } from '../catalog/github-client.js';
import { InMemoryStore } from '../platform/store.js';
import { createGameCreator } from './create-game.js';
import { createResumeBuild } from './resume-build.js';
import { withPoints } from './round-points.js';

const UID = 'g:ada';
const log = { error: vi.fn(), info: vi.fn() };
afterEach(() => vi.clearAllMocks());

async function setup(points: number) {
  const store = new InMemoryStore();
  await store.upsertUser({ uid: UID });
  await store.setCreationLimits({ roundPointsMode: 'on' });
  if (points) await store.points.credit({ id: 'tx-1', uid: UID, points, at: new Date().toISOString() });
  const gate = withPoints(
    createManagedAvailabilityGate({
      store,
      hasPlatformBackend: true,
      configuredVendors: new Set(['anthropic']),
      defaultVendor: 'anthropic',
      peekTtlMs: 0,
    }),
    store,
  );
  const backend = {
    name: 'managed:test',
    dispatch: vi.fn(async () => ({ ref: 'ref-1' })),
    resume: vi.fn(async () => ({ ref: 'ref-2' })),
    observe: async () => null,
    cancel: async () => ({ enforced: true }),
  } satisfies AgentBackend;
  const resume = createResumeBuild({
    store,
    submissionTokenSecret: 'secret',
    managedAvailabilityGate: gate,
    now: Date.now,
    notifyAppBaseUrl: 'https://example.test',
    backendFor: async () => backend,
    backendByStoredName: () => backend,
    builderOf: () => 'platform',
    recordSessionCost: async () => {},
    releaseWorkspace: async () => {},
    seedFromLatestDelivery: async () => undefined,
  });
  const dispatchQueuedJob = vi.fn(async () => {});
  const { createGame } = createGameCreator({
    store,
    githubClient: {} as GitHubClient,
    submissionTokenSecret: 'secret',
    contentChecker: {
      check: async () => ({ allowed: true }),
      checkFields: async () => ({ allowed: true }),
    },
    creationGate: null,
    managedAvailabilityGate: gate,
    now: Date.now,
    log: log as never,
    dailySubmissionQuota: 100,
    maxSubmissionsPerWindow: 100,
    rateLimitWindowMs: 1000,
    submissionsByIp: new Map(),
    isSlugClaimed: async () => false,
    confirmSlugClaim: async (_, slug) => slug,
    dispatchQueuedJob,
  });
  const create = (builder: 'platform' | 'self') =>
    createGame({
      uid: UID,
      ip: '203.0.113.1',
      payload: { title: 'Sky Dodge', concept: 'Dodge the falling clouds and collect bright stars.', builder },
      log,
    });
  const job = async () => {
    const jobId = await store.allocateJobId();
    await store.createSubmission(jobId, UID, 'Sky Dodge');
    await store.ensureRoundGeneration(jobId);
    return jobId;
  };
  return { store, backend, resume, create, job, dispatchQueuedJob, balance: () => store.points.balance(UID) };
}

const creator = { by: 'creator', reason: 'feedback' } as const;

describe('points on a new game', () => {
  it('holds the new game price before the round is queued', async () => {
    const { create, balance, dispatchQueuedJob } = await setup(4);
    expect(await create('platform')).toMatchObject({ ok: true });
    expect(dispatchQueuedJob).toHaveBeenCalledTimes(1);
    expect(await balance()).toEqual({ available: 1, held: 3 });
  });

  it('refuses a new game the balance does not cover', async () => {
    const { create, balance, dispatchQueuedJob } = await setup(2);
    expect(await create('platform')).toMatchObject({ ok: false, status: 409, reason: 'no_points' });
    expect(dispatchQueuedJob).not.toHaveBeenCalled();
    expect(await balance()).toEqual({ available: 2, held: 0 });
  });

  it('asks nothing of a creator who brings an agent', async () => {
    const { create, balance } = await setup(0);
    expect(await create('self')).toMatchObject({ ok: true });
    expect(await balance()).toEqual({ available: 0, held: 0 });
  });
});

describe('points on another round', () => {
  it('pays once, and lets our own nudge through', async () => {
    const { resume, job, balance, backend } = await setup(1);
    const jobId = await job();
    expect(await resume({ jobId, feedback: 'faster', locale: 'en', log, transition: creator })).toEqual({
      started: true,
    });
    expect(await resume({ jobId, feedback: '', locale: 'en', log, undelivered: true })).toEqual({ started: true });
    expect(backend.dispatch.mock.calls.length + backend.resume.mock.calls.length).toBe(2);
    expect(await balance()).toEqual({ available: 0, held: 1 });
  });

  it('gives the point back when the session never starts', async () => {
    const { resume, job, balance, backend } = await setup(1);
    backend.dispatch.mockRejectedValueOnce(new Error('vendor down'));
    const jobId = await job();
    expect(await resume({ jobId, feedback: 'faster', locale: 'en', log, transition: creator })).toMatchObject({
      started: false,
    });
    expect(await balance()).toEqual({ available: 1, held: 0 });
  });

  it('charges a message that reopens an undelivered draft', async () => {
    const { resume, job, backend } = await setup(0);
    const jobId = await job();
    const input = { jobId, feedback: 'faster', locale: 'en', log, undelivered: true, transition: creator };
    expect(await resume(input)).toMatchObject({ started: false, unavailableReason: 'no_points' });
    expect(backend.dispatch).not.toHaveBeenCalled();
  });

  it('lets an operator retry without the creator paying', async () => {
    const { resume, job, balance } = await setup(0);
    const transition = { by: 'operator', reason: 'operator_retry' } as const;
    expect(await resume({ jobId: await job(), feedback: 'again', locale: 'en', log, transition })).toEqual({
      started: true,
    });
    expect(await balance()).toEqual({ available: 0, held: 0 });
  });
});
