import { describe, expect, it } from 'vitest';
import { buildApp } from './platform/app.js';
import type { GamesStore } from './delivery/games-store.js';
import type { GitHubClient } from './catalog/github-client.js';
import type { InternalAuthVerifier } from './platform/internal-auth.js';
import { InMemoryStore } from './platform/store.js';

// Background sweep alone, no status page open, must emit round events.
const acceptAll: InternalAuthVerifier = { verify: async () => true };
const github: GitHubClient = {
  getIssueState: async () => ({ state: 'open' }),
  findLinkedPR: async () => null,
  getGameSources: async () => null,
  getGameMedia: async () => null,
  getCatalog: async () => [],
};

async function sweepOnce(store: InMemoryStore, gamesStore?: Partial<GamesStore>) {
  const app = await buildApp({
    store,
    sessionSecret: 'dev-session-secret-change-me',
    submissionRoutes: {
      githubToken: 'token',
      submissionTokenSecret: 'submission-secret',
      gamesRepo: 'gamedevpl/www.gamedev.pl-games',
      githubClient: github,
      internalAuthVerifier: acceptAll,
      ...(gamesStore ? { agentChannel: { gamesStore: gamesStore as GamesStore } } : {}),
    },
  });
  const res = await app.inject({
    method: 'POST',
    url: '/api/internal/notify-sweep',
    headers: { authorization: 'Bearer scheduler-token' },
  });
  expect(res.statusCode).toBe(200);
  await app.close();
}

async function building(store: InMemoryStore, jobId: number) {
  await store.createSubmission(jobId, 'g:owner', 'Sky Dodge');
  await store.recordJobTransition(jobId, { to: 'building', at: new Date().toISOString(), by: 'agent' });
}

const ids = async (store: InMemoryStore) => (await store.listNotifications('g:owner')).map((n) => n.id);

describe('notify sweep round events', () => {
  it('agent asking fires from the record, once across sweeps', async () => {
    const store = new InMemoryStore();
    await building(store, 501);
    await store.setSubmissionAgentState(501, 'waiting_for_user', 'session-1');
    await store.touchLastAgentSignalAt(501, new Date().toISOString());
    await sweepOnce(store);
    await sweepOnce(store);
    expect((await ids(store)).filter((id) => id.startsWith('sub-501-ask-r'))).toHaveLength(1);
  });

  it('failed fires once per round', async () => {
    const store = new InMemoryStore();
    await building(store, 502);
    await store.recordJobTransition(502, { to: 'failed', at: new Date().toISOString(), by: 'agent' });
    await sweepOnce(store);
    await sweepOnce(store);
    const failed = (await ids(store)).filter((id) => id.startsWith('sub-502-failed'));
    expect(failed).toHaveLength(1);
    expect(await ids(store)).not.toContain('sub-502-needs-changes');
  });

  it('draft ready fires from the manifest verdict, once across sweeps', async () => {
    const store = new InMemoryStore();
    await building(store, 503);
    await store.setSubmissionSlug(503, 'sky-dodge');
    await store.setSubmissionPreviewVersion(503, 'v1');
    const gamesStore: Partial<GamesStore> = {
      getManifest: async () => ({ previewGate: { green: true, ranAt: new Date().toISOString() } }) as never,
    };
    await sweepOnce(store, gamesStore);
    await sweepOnce(store, gamesStore);
    expect((await ids(store)).filter((id) => id.startsWith('sub-503-draft-'))).toHaveLength(1);
  });

  it('draft ready still fires when the green verdict moves the round into review', async () => {
    const store = new InMemoryStore();
    await building(store, 504);
    await store.setSubmissionSlug(504, 'sky-dodge');
    await store.setSubmissionPreviewVersion(504, 'v1');
    await store.recordJobTransition(504, { to: 'ready_for_review', at: new Date().toISOString(), by: 'gate' });
    const gamesStore: Partial<GamesStore> = {
      getManifest: async () => ({ previewGate: { green: true, ranAt: new Date().toISOString() } }) as never,
    };
    await sweepOnce(store, gamesStore);
    await sweepOnce(store, gamesStore);
    expect((await ids(store)).filter((id) => id.startsWith('sub-504-draft-'))).toHaveLength(1);
  });
});
