import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { GitHubClient } from '../catalog/github-client.js';
import { AGENT_CHANNEL_ROUTES } from '@gamedevpl/contract';
import { mintAgentToken } from '../platform/agent-token.js';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { activeGateHold, gateHoldStatus } from '../platform/gate-hold.js';
import { InMemoryStore } from '../platform/store.js';
import { mintToken } from '../platform/submission-token.js';
import type { GamesStore } from './games-store.js';

const SECRET = 'test-secret';
const SESSION_SECRET = 'dev-session-secret-change-me';
const JOB = 71;
const SLUG = 'comet-courier';
const ENGINE = 'b'.repeat(40);

describe('a delivery held by a closed gate', () => {
  let app: FastifyInstance;
  let store: InMemoryStore;
  let staged: Map<string, string>;
  let delivered: Array<{ mode?: string; files: Array<{ path: string; content: string }> }>;
  afterEach(async () => {
    await app?.close();
  });

  async function setup() {
    store = new InMemoryStore();
    for (const uid of ['g:owner', 'g:stranger']) await store.upsertUser({ uid, tier: 'free' });
    await store.createSubmission(JOB, 'g:owner', 'Comet Courier');
    await store.setSubmissionSlug(JOB, SLUG);
    await store.setRoundBuilder(JOB, 'platform');
    await store.recordJobTransition(JOB, { to: 'dispatched', at: new Date().toISOString(), by: 'system' });
    await store.setSubmissionSeed(JOB, {
      slug: SLUG,
      files: [
        { path: 'game.ts', content: 'seed' },
        { path: 'SPEC.md', content: '# Comet Courier' },
      ],
      references: [],
    });
    staged = new Map([['game.ts', 'finished']]);
    delivered = [];
    const listing = () => ({
      files: [...staged].map(([path, content]) => ({ path, bytes: content.length, stagedBy: 'agent' })),
      totalBytes: 0,
      maxBytes: 1_000_000,
      maxFiles: 64,
      updatedAt: null,
    });
    const gamesStore = {
      putCandidateSources: async (input: (typeof delivered)[number]) => {
        delivered.push(input);
        return { version: `v${delivered.length}`, manifest: {} };
      },
      getManifest: async (_slug: string, version: string) => {
        const sources = delivered[Number(version.slice(1)) - 1];
        return sources ? { sourceFiles: sources.files.map((file) => file.path), roundGeneration: 1 } : null;
      },
      getSourceFile: async (_slug: string, version: string, path: string) =>
        delivered[Number(version.slice(1)) - 1]?.files.find((file) => file.path === path)?.content ?? null,
      getDerivedArtifact: async () => null,
      listStagedSources: async () => listing(),
      getStagedSourceFiles: async () => [...staged].map(([path, content]) => ({ path, content })),
      clearStagedSources: async () => {
        const cleared = staged.size;
        staged.clear();
        return { cleared };
      },
    } as unknown as GamesStore;
    app = await buildApp({
      store,
      sessionSecret: SESSION_SECRET,
      submissionRoutes: {
        githubClient: {} as GitHubClient,
        githubToken: 'gh-token',
        submissionTokenSecret: SECRET,
        creationLimitsTtlMs: 0,
        agentChannel: { gamesStore, onSourcesDelivered: async () => ({ accepted: true, buildId: 'build-1' }) },
      },
    });
  }

  const agent = (url: string, payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${mintAgentToken(JOB, SECRET, { roundGeneration: 1 })}` },
      payload,
    });
  const submit = (extra: Record<string, unknown> = {}) =>
    agent(AGENT_CHANNEL_ROUTES.SOURCES, {
      slug: SLUG,
      fromStaged: true,
      mode: 'preview',
      kitEngineRef: ENGINE,
      ...extra,
    });
  const cookies = (uid: string) => ({ [SESSION_COOKIE_NAME]: mintSessionToken(uid, SESSION_SECRET) });
  const hold = async (uid = 'g:owner') =>
    (
      await app.inject({ method: 'GET', url: `/api/submissions/${mintToken(JOB, SECRET)}`, cookies: cookies(uid) })
    ).json().gateHold;
  const retry = (mode = 'preview') =>
    app.inject({
      method: 'POST',
      url: `/api/me/studio/games/${SLUG}/sources/deliver`,
      cookies: cookies('g:owner'),
      payload: { mode, attestation: true },
    });

  it('tells the owner, then delivers the staged files on their retry', async () => {
    await setup();
    await store.setCreationLimits({ gatePaused: true }, 'operator');
    expect((await submit()).json()).toMatchObject({ accepted: false, rejected: 'gate_capacity' });
    // Still the agent's to handle until it ends.
    expect(await hold()).toBeUndefined();
    await agent(AGENT_CHANNEL_ROUTES.END, {});
    expect(await hold()).toEqual({ state: 'paused', since: expect.any(String), mode: 'preview' });
    expect(await hold('g:stranger')).toBeUndefined();

    expect((await retry()).json()).toMatchObject({ accepted: false, rejected: 'gate_capacity' });
    expect(staged.size).toBe(1);
    expect(delivered).toHaveLength(0);

    await store.setCreationLimits({ gatePaused: false }, 'operator');
    expect(await hold()).toMatchObject({ state: 'ready' });
    expect((await retry()).json()).toMatchObject({ accepted: true, mode: 'preview', gateStarted: true });
    // The seed fills what the agent never had to stage.
    expect(delivered[0]?.files).toEqual([
      { path: 'game.ts', content: 'finished' },
      { path: 'SPEC.md', content: '# Comet Courier' },
    ]);
    expect(await hold()).toBeUndefined();
    expect((await store.getSubmission(JOB))?.gateHold).toBeUndefined();
  });

  it('keeps a held publish on the publish lane over an older candidate', async () => {
    await setup();
    expect((await submit({ mode: 'publish' })).json()).toMatchObject({ accepted: true });
    expect((await store.getSubmission(JOB))?.state).toBe('submitted');
    staged.set('game.ts', 'newer');
    await store.setCreationLimits({ gatePaused: true }, 'operator');
    expect((await submit({ mode: 'publish' })).json()).toMatchObject({ rejected: 'gate_capacity' });
    await agent(AGENT_CHANNEL_ROUTES.END, {});
    expect(await hold()).toMatchObject({ state: 'paused', mode: 'publish' });

    const record = (await store.getSubmission(JOB))!;
    const gate = { peek: async () => ({ allowed: true }) };
    // A viewer who may not publish gets no way to send.
    const other = await gateHoldStatus(store, record, gate, Date.now(), 'g:stranger');
    expect(other).toEqual({ state: 'ready', since: expect.any(String) });

    await store.setCreationLimits({ gatePaused: false }, 'operator');
    expect((await retry('publish')).json()).toMatchObject({ accepted: true, mode: 'publish' });
    expect(await store.getSubmission(JOB)).toMatchObject({ state: 'submitted', deliveredVersion: 'v2' });
  });

  it('holds nothing when files travelled inline and were not kept', async () => {
    await setup();
    await store.setCreationLimits({ gatePaused: true }, 'operator');
    await submit({ files: [{ path: 'game.ts', content: 'inline' }] });
    expect((await store.getSubmission(JOB))?.gateHold).toBeUndefined();
  });

  it('names the reset when the daily allowance is spent', async () => {
    await setup();
    await store.setGateHold(JOB, '2026-12-21T20:51:00.000Z', 1);
    await store.markAgentEnded(JOB, undefined, 'end', 1);
    const record = (await store.getSubmission(JOB))!;
    const gate = { peek: async () => ({ allowed: false, reason: 'over_capacity' }) };
    expect(await gateHoldStatus(store, record, gate, Date.parse('2026-12-31T21:00:00.000Z'))).toEqual({
      state: 'daily_cap',
      since: '2026-12-21T20:51:00.000Z',
      mode: 'preview',
      resetsAt: '2027-01-01T00:00:00.000Z',
    });
    expect(activeGateHold({ ...record, roundGeneration: 2 })).toBeUndefined();
  });
});
