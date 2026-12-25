import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentBackend, BuildBrief } from '../agent-surface/agent-backend.js';
import type { GamesStore } from '../delivery/games-store.js';
import type { CatalogGameEntry, GameSources, GitHubClient, LinkedPullRequest } from '../catalog/github-client.js';
import { mintAgentToken } from '../platform/agent-token.js';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';
import { mintToken } from '../platform/submission-token.js';

const secret = 'stop-round-test-secret';
const sessionSecret = 'dev-session-secret-change-me';
const CONCEPT = 'A squad tactics game about clearing rooms with careful timing and cover.';
const KIT_REF = 'abcdef1234567890';
const FILES = [
  { path: 'SPEC.md', content: '---\ntitle: Stop Test\n---\n' },
  { path: 'game.ts', content: 'export {};' },
  { path: 'TRACE.json', content: '{"samples":[]}' },
  { path: 'PLAYTEST.json', content: '{"expectProgress":["round-start"]}' },
  { path: 'AGENT.json', content: '{"policy":"capture"}' },
  {
    path: 'GAME.json',
    content: JSON.stringify({
      engine: { modules: [] },
      howToPlay: { goal: { en: 'Win', pl: 'Wygraj' }, hint: { en: 'Play', pl: 'Graj' } },
    }),
  },
];

function stubGitHub(): GitHubClient {
  return {
    getIssueState: async () => ({ state: 'open' as const }),
    findLinkedPR: async (): Promise<LinkedPullRequest | null> => null,
    createIssueComment: async () => ({ id: 1 }),
    updateIssueBody: async () => {},
    closeIssue: async () => {},
    ensureOpenPullRequest: async () => ({ number: 1 }),
    deleteBranch: async () => {},
    getGameSources: async (): Promise<GameSources | null> => null,
    getGameMedia: async () => null,
    getCatalog: async (): Promise<CatalogGameEntry[]> => [],
    getProgressNotes: async () => null,
  };
}

function platformStub() {
  const briefs: BuildBrief[] = [];
  const canceledRefs: string[] = [];
  const backend: AgentBackend = {
    name: 'managed:stub',
    dispatch: async (brief) => {
      briefs.push(brief);
      return { ref: `managed-${briefs.length}`, workspace: `branch-${briefs.length}` };
    },
    resume: async (brief) => {
      briefs.push(brief);
      return { ref: `managed-r-${briefs.length}`, workspace: `branch-r-${briefs.length}` };
    },
    observe: async () => null,
    cancel: async (ref) => {
      canceledRefs.push(ref);
      return { enforced: true };
    },
  };
  return { backend, briefs, canceledRefs };
}

function stubGamesStore(): GamesStore {
  const versions = new Map<string, { files: typeof FILES; mode?: 'preview' | 'publish' }>();
  let count = 0;
  return {
    putCandidateSources: async (input: { slug: string; jobId: number; files: typeof FILES; mode?: string }) => {
      const version = `v${++count}`;
      const mode = input.mode === 'preview' ? 'preview' : 'publish';
      versions.set(`${input.slug}:${version}`, { files: input.files, mode });
      return {
        version,
        manifest: {
          slug: input.slug,
          version,
          createdAt: new Date().toISOString(),
          jobId: input.jobId,
          deliveryMode: mode,
          sourceFiles: input.files.map((f) => f.path),
        },
      };
    },
    getManifest: async (slug: string, version: string) => {
      const hit = versions.get(`${slug}:${version}`);
      if (!hit) return null;
      return {
        slug,
        version,
        createdAt: new Date().toISOString(),
        jobId: 0,
        deliveryMode: hit.mode,
        sourceFiles: hit.files.map((f) => f.path),
      };
    },
    getSourceFile: async (slug: string, version: string, path: string) =>
      versions.get(`${slug}:${version}`)?.files.find((f) => f.path === path)?.content ?? null,
    putGateResult: async () => {},
    putHealthResult: async () => {},
    putDerivedArtifact: async () => {},
    getDerivedArtifact: async () => null,
    getKitRegistry: async () => null,
  } as unknown as GamesStore;
}

async function createApp() {
  const platform = platformStub();
  const store = new InMemoryStore();
  await store.upsertUser({ uid: 'g:creator', email: 'c@example.com', betaStatus: 'approved' });
  await store.upsertUser({ uid: 'g:other', email: 'o@example.com', betaStatus: 'approved' });
  const app = await buildApp({
    store,
    sessionSecret,
    submissionRoutes: {
      githubClient: stubGitHub(),
      githubToken: 'gh',
      submissionTokenSecret: secret,
      agentBackend: platform.backend,
      agentChannel: { gamesStore: stubGamesStore() },
    },
  });
  return { app, store, ...platform };
}

function authHeaders(uid = 'g:creator') {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

function agentHeaders(jobId: number, roundGeneration = 1) {
  return { authorization: `Bearer ${mintAgentToken(jobId, secret, { roundGeneration })}` };
}

async function startRound(
  ctx: Awaited<ReturnType<typeof createApp>>,
  builder: 'platform' | 'self',
): Promise<{ jobId: number; slug: string }> {
  const submit = await ctx.app.inject({
    method: 'POST',
    url: '/api/submissions',
    headers: authHeaders(),
    payload: { title: `Stop ${builder}`, concept: CONCEPT, builder },
  });
  expect(submit.statusCode).toBe(200);
  const slug = submit.json().slug as string;
  let jobId = 0;
  await vi.waitFor(async () => {
    const record = (await ctx.store.listSubmissionsByOwner('g:creator')).find((r) => r.slug === slug);
    expect(record?.dispatch?.refs.length).toBeGreaterThan(0);
    jobId = record!.jobId;
  });
  return { jobId, slug };
}

async function deliverPreview(ctx: Awaited<ReturnType<typeof createApp>>, jobId: number, slug: string) {
  const generation = (await ctx.store.getSubmission(jobId))?.roundGeneration ?? 1;
  const delivery = await ctx.app.inject({
    method: 'POST',
    url: '/api/agent/build/sources',
    headers: agentHeaders(jobId, generation),
    payload: { slug, files: FILES, kitEngineRef: KIT_REF, mode: 'preview' },
  });
  expect(delivery.statusCode).toBe(200);
  const record = await ctx.store.getSubmission(jobId);
  expect(record?.state).toBe('building');
  expect(record?.previewVersion).toBeTruthy();
  return record!.previewVersion!;
}

function stop(ctx: Awaited<ReturnType<typeof createApp>>, jobId: number, uid = 'g:creator') {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/submissions/${mintToken(jobId, secret)}/stop`,
    headers: authHeaders(uid),
  });
}

describe('POST /api/submissions/:token/stop', () => {
  let ctx: Awaited<ReturnType<typeof createApp>> | null = null;

  afterEach(async () => {
    await ctx?.app.close();
    ctx = null;
  });

  it('stops a running platform round, keeps its work and opens no new round', async () => {
    ctx = await createApp();
    const { jobId, slug } = await startRound(ctx, 'platform');
    const kept = await deliverPreview(ctx, jobId, slug);
    const before = (await ctx.store.getSubmission(jobId))!;
    const dispatches = ctx.briefs.length;

    const res = await stop(ctx, jobId);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      ok: true,
      stopped: true,
      state: 'needs_changes',
      builder: 'platform',
      roundBudget: 'used',
      roundGeneration: (before.roundGeneration ?? 1) + 1,
      keptVersion: kept,
    });
    const after = (await ctx.store.getSubmission(jobId))!;
    expect(after.state).toBe('needs_changes');
    expect(after.transitions?.at(-1)).toMatchObject({ by: 'creator', reason: 'creator_stopped' });
    expect(after.previewVersion).toBe(kept);
    expect(after.abandonedAt).toBeUndefined();
    expect(after.roundClosed).toMatchObject({ reason: 'creator_action', detail: 'creator_stopped' });
    expect(ctx.canceledRefs).toEqual([before.dispatch!.refs.at(-1)]);
    expect(ctx.briefs).toHaveLength(dispatches);

    // The stopped session's token no longer works.
    const late = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/build/progress',
      headers: agentHeaders(jobId, before.roundGeneration ?? 1),
      payload: { text: 'still going' },
    });
    expect(late.statusCode).toBe(401);

    const status = await ctx.app.inject({ method: 'GET', url: `/api/submissions/${mintToken(jobId, secret)}` });
    expect(status.json()).toMatchObject({ status: 'needs_changes', failure: { reason: 'creator_stopped' } });
  });

  it('answers a repeated stop with the same result and cancels once', async () => {
    ctx = await createApp();
    const { jobId, slug } = await startRound(ctx, 'platform');
    await deliverPreview(ctx, jobId, slug);

    const first = await stop(ctx, jobId);
    const second = await stop(ctx, jobId);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(ctx.canceledRefs).toHaveLength(1);
    expect(
      (await ctx.store.getSubmission(jobId))?.transitions?.filter((t) => t.reason === 'creator_stopped'),
    ).toHaveLength(1);
  });

  it('stops a platform round that is open for gate repair', async () => {
    ctx = await createApp();
    const { jobId, slug } = await startRound(ctx, 'platform');
    const kept = await deliverPreview(ctx, jobId, slug);
    await ctx.store.recordJobTransition(jobId, {
      to: 'needs_changes',
      at: new Date().toISOString(),
      by: 'gate',
      reason: 'gate_red',
    });
    const generation = (await ctx.store.getSubmission(jobId))?.roundGeneration ?? 1;

    const res = await stop(ctx, jobId);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ roundGeneration: generation + 1, keptVersion: kept });
    expect((await ctx.store.getSubmission(jobId))?.transitions?.at(-1)?.reason).toBe('creator_stopped');
  });

  it('refuses a round built by the creator’s own agent', async () => {
    ctx = await createApp();
    const { jobId } = await startRound(ctx, 'self');
    await ctx.store.recordJobTransition(jobId, {
      to: 'building',
      at: new Date().toISOString(),
      by: 'agent',
      reason: 'channel_activity',
    });

    const res = await stop(ctx, jobId);

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'not_platform_round', builder: 'self' });
    expect((await ctx.store.getSubmission(jobId))?.state).toBe('building');
  });

  it('refuses when no round is running', async () => {
    ctx = await createApp();
    const { jobId, slug } = await startRound(ctx, 'platform');
    await deliverPreview(ctx, jobId, slug);
    await ctx.store.recordJobTransition(jobId, {
      to: 'ready_for_review',
      at: new Date().toISOString(),
      by: 'gate',
      reason: 'preview_gate_green',
    });

    const res = await stop(ctx, jobId);

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'no_running_round', state: 'ready_for_review' });
    expect(ctx.canceledRefs).toEqual([]);
  });

  it('asks to retry while the round is still starting', async () => {
    ctx = await createApp();
    const { jobId } = await startRound(ctx, 'platform');
    expect((await ctx.store.getSubmission(jobId))?.state).toBe('dispatched');

    const res = await stop(ctx, jobId);

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'round_starting' });
  });

  it('refuses a caller who cannot build the game', async () => {
    ctx = await createApp();
    const { jobId, slug } = await startRound(ctx, 'platform');
    await deliverPreview(ctx, jobId, slug);

    const res = await stop(ctx, jobId, 'g:other');

    expect(res.statusCode).toBe(403);
    expect((await ctx.store.getSubmission(jobId))?.state).toBe('building');
    expect(ctx.canceledRefs).toEqual([]);
  });
});
