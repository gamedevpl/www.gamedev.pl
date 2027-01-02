import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import type { GitHubClient } from '../catalog/github-client.js';
import { buildApp } from '../platform/app.js';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { fakeFirestore } from '../store/fake-firestore.js';
import { createDispatcher } from './dispatch-build.js';
import { abandonImprovement } from './improvement-admission.js';

const JOB = 1_000_592;
const AT = '2027-01-01T19:08:06.000Z';
const log = { error: vi.fn() };

const githubClient: GitHubClient = {
  getIssueState: async () => ({ state: 'open' }),
  findLinkedPR: async () => null,
  getGameSources: async () => null,
  getGameMedia: async () => null,
  getCatalog: async () => [],
};

function backendSpy() {
  const dispatch = vi.fn(async () => ({ ref: 'platform-1', workspace: 'platform/1' }));
  const backend: AgentBackend = {
    name: 'managed:stub',
    dispatch,
    resume: dispatch,
    observe: async () => null,
    cancel: async () => ({ enforced: false }),
  };
  return { backend, dispatch };
}

function dispatcherDeps(store: Store, backend: AgentBackend): Parameters<typeof createDispatcher>[0] {
  return {
    store,
    submissionTokenSecret: 'secret',
    gameSeeder: undefined,
    now: () => Date.parse(AT),
    notifyAppBaseUrl: 'https://test.invalid',
    backendFor: async () => backend,
    builderOf: () => 'platform',
    recordSessionCost: async () => {},
    seedDeliveryFor: () => 'channel',
    seedBuild: async () => ({ reason: 'unused' }),
    publishSeedPreview: async () => {},
  };
}

const stores: [string, () => Store][] = [
  ['memory', () => new InMemoryStore()],
  ['firestore', () => new FirestoreStore(fakeFirestore().db)],
];

describe('an abandoned improvement round stays abandoned', () => {
  let app: FastifyInstance | undefined;
  afterEach(async () => app?.close());

  it('ignores a sweep that read the job before it was queued and abandoned', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:creator' });
    await store.createSubmission(JOB, 'g:creator', 'Improve Valley');
    const list = store.listOpenRounds.bind(store);
    vi.spyOn(store, 'listOpenRounds').mockImplementation(async () => {
      const stale = await list();
      await store.recordJobTransition(JOB, { to: 'queued', at: AT, by: 'agent', reason: 'agent_open_round' });
      await abandonImprovement(store, JOB, () => Date.parse(AT));
      return stale;
    });
    app = await buildApp({
      store,
      sessionSecret: 'test-session-secret',
      submissionRoutes: {
        githubClient,
        githubToken: 'gh',
        submissionTokenSecret: 'test-secret',
        agentBackend: backendSpy().backend,
        internalAuthVerifier: { verify: async () => true },
      },
    });
    const res = await app.inject({ method: 'POST', url: '/api/internal/notify-sweep' });
    expect(res.statusCode).toBe(200);
    const record = await store.getSubmission(JOB);
    expect(record?.transitions?.map((t) => t.reason)).toEqual(['agent_open_round', 'improvement_not_dispatched']);
    expect(record?.state).toBe('abandoned');
  });

  describe.each(stores)('%s store', (_name, makeStore) => {
    async function revived() {
      const store = makeStore();
      await store.createSubmission(JOB, 'g:creator', 'Improve Valley');
      await store.setSubmissionBrief(JOB, { spec: 'Fix the landing button.', qa: [] });
      await store.recordJobTransition(JOB, { to: 'queued', at: AT, by: 'agent', reason: 'agent_open_round' });
      await store.setSubmissionAbandoned(JOB, AT);
      return store;
    }

    it('refuses an observation whose state is no longer current', async () => {
      const store = makeStore();
      await store.createSubmission(JOB, 'g:creator', 'Improve Valley');
      const adopt = { to: 'queued', at: AT, by: 'reconciler', reason: 'adopted_from_derived_status' } as const;
      await store.recordJobTransition(JOB, { to: 'building', at: AT, by: 'agent', reason: 'started' });
      expect(await store.recordJobTransition(JOB, adopt, { observedState: null })).toBe(false);
      expect((await store.getSubmission(JOB))?.state).toBe('building');
    });

    it('still adopts a job that has no state', async () => {
      const store = makeStore();
      await store.createSubmission(JOB, 'g:creator', 'Legacy job');
      // The sweep writes this just before it adopts.
      await store.setSubmissionLastStatus(JOB, 'queued');
      const adopt = { to: 'queued', at: AT, by: 'reconciler', reason: 'adopted_from_derived_status' } as const;
      expect(await store.recordJobTransition(JOB, adopt, { observedState: null })).toBe(true);
    });

    it('starts no agent for a queued job that was abandoned', async () => {
      const store = await revived();
      const { backend, dispatch } = backendSpy();
      const dispatcher = createDispatcher(dispatcherDeps(store, backend));
      const skipped = { outcome: 'skipped', reason: 'abandoned' };
      expect(await dispatcher.redispatchQueuedJob({ jobId: JOB, log })).toEqual(skipped);
      expect(await dispatcher.dispatchQueuedJob({ jobId: JOB, log })).toEqual(skipped);
      expect(await store.claimDispatchReaperAttempt(JOB, AT)).toBe(false);
      expect(await store.claimInitialDispatch(JOB, AT)).toBe(false);
      expect(dispatch).not.toHaveBeenCalled();
    });
  });
});
