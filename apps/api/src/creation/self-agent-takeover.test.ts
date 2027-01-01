import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import type { GitHubClient } from '../catalog/github-client.js';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';
import { mintToken } from '../platform/submission-token.js';
import { isSweepActive } from '../platform/sweep-scope.js';

const secret = 'takeover-test-secret';
const sessionSecret = 'dev-session-secret-change-me';
const JOB = 1_000_004;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const backend: AgentBackend = {
  name: 'managed:stub',
  dispatch: async () => ({ ref: 'platform-1', workspace: 'platform/1' }),
  resume: async () => ({ ref: 'platform-2', workspace: 'platform/2' }),
  observe: async () => null,
  cancel: async () => ({ enforced: false }),
};

const githubClient: GitHubClient = {
  getIssueState: async () => ({ state: 'open' }),
  findLinkedPR: async () => null,
  getGameSources: async () => null,
  getGameMedia: async () => null,
  getCatalog: async () => [],
};

describe('taking a red round over from a vanished self agent', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => app?.close());

  async function redRound(minutesSilent: number) {
    const store = new InMemoryStore();
    const at = minutesAgo(minutesSilent);
    await store.upsertUser({ uid: 'g:creator', email: 'c@example.com', betaStatus: 'approved' });
    await store.createSubmission(JOB, 'g:creator', 'Gone Agent');
    await store.setRoundBuilder(JOB, 'self', { resetRoundBudget: false });
    await store.recordDispatch(JOB, { backend: 'self', ref: 'self-1' });
    await store.touchLastAgentSignalAt(JOB, at);
    await store.recordJobTransition(JOB, { to: 'submitted', at, by: 'agent', reason: 'sources_delivered' });
    await store.recordJobTransition(JOB, { to: 'needs_changes', at, by: 'gate', reason: 'gate_red' });
    await store.setSubmissionNotifiedStatus(JOB, 'needs_changes');
    app = await buildApp({
      store,
      sessionSecret,
      submissionRoutes: {
        githubClient,
        githubToken: 'gh',
        submissionTokenSecret: secret,
        agentBackend: backend,
        internalAuthVerifier: { verify: async () => true },
      },
    });
    return { app, store };
  }

  it.each([
    { minutesSilent: 20, statusCode: 200, builder: 'platform' },
    { minutesSilent: 5, statusCode: 202, builder: 'self' },
  ])('a creator stop after $minutesSilent silent minutes answers $statusCode', async (expected) => {
    const { app, store } = await redRound(expected.minutesSilent);
    await store.appendCreatorMessage(JOB, 'make the ship slower');
    const handoff = await app.inject({
      method: 'POST',
      url: `/api/submissions/${mintToken(JOB, secret)}/handoff`,
      headers: { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken('g:creator', sessionSecret)}` },
      payload: { stopActiveSelfAgent: true },
    });
    expect(handoff.statusCode).toBe(expected.statusCode);
    expect((await store.getSubmission(JOB))?.builder).toBe(expected.builder);
    // The queued request must reach whoever builds next.
    expect(await store.listPendingCreatorMessages(JOB)).toHaveLength(1);
  });

  it('the sweep completes a handoff nobody acked', async () => {
    const { app, store } = await redRound(60);
    await store.requestBuilderHandoff(JOB, 'platform', minutesAgo(11), true, 'g:creator');
    const swept = await app.inject({
      method: 'POST',
      url: '/api/internal/notify-sweep',
      headers: { authorization: 'Bearer scheduler-token' },
    });
    expect(swept.statusCode).toBe(200);
    const record = await store.getSubmission(JOB);
    expect(record?.builder).toBe('platform');
    expect(record?.builderHandoff).toBeUndefined();
  });

  it('keeps a red round in the sweep only while an ack is owed', () => {
    const red = { lastNotifiedStatus: 'needs_changes', state: 'needs_changes' } as const;
    expect(isSweepActive({ ...red, builderHandoff: { awaitsAgentAck: true } })).toBe(true);
    expect(isSweepActive({ ...red, builderHandoff: { awaitsAgentAck: false } })).toBe(false);
    expect(isSweepActive({ ...red, builderHandoff: { awaitsAgentAck: true, acknowledgedAt: 'x' } })).toBe(false);
  });
});
