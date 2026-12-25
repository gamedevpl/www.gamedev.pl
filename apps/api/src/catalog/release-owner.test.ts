import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { opsHeaders, opsTestVerifier, opsUrl } from '../platform/ops-console.fixture.js';
import { InMemoryStore } from '../platform/store.js';
import type { CatalogGameEntry, GitHubClient } from './github-client.js';
import { withSnapshot } from './local-snapshot-reader.js';

const secret = 'dev-session-secret-change-me';
const base = {
  genre: 'Puzzle',
  controls: 'Drag',
  status: 'published',
  media: null,
  multiplayer: null,
  saves: null,
  world: null,
  sensing: null,
  editor: null,
  orientation: 'any',
  submittedBy: 'gamedev-platform',
} as const;
const catalog: CatalogGameEntry[] = [
  { ...base, slug: 'demo', title: 'Demo', standalone: true },
  { ...base, slug: 'repo-game', title: 'Repo game' },
];

describe('standalone release owner', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function setup() {
    const store = new InMemoryStore();
    for (const name of ['ada', 'grace']) {
      await store.upsertUser({ uid: `g:${name}` });
      await store.claimHandle(`g:${name}`, name, '2026-08-01T00:00:00.000Z');
    }
    const app = await buildApp({
      store,
      sessionSecret: secret,
      adminUids: 'g:admin',
      opsConsole: { verifier: opsTestVerifier },
      submissionRoutes: {
        githubToken: 'test',
        submissionTokenSecret: 'test-secret',
        ...withSnapshot({ getCatalog: async () => catalog, getGameFile: async () => null } as unknown as GitHubClient),
      },
    });
    apps.push(app);
    await store.upsertUser({ uid: 'g:admin' });
    const as = (uid: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, secret)}` });
    const assign = (slug: string, handle: string, uid = 'g:admin') =>
      app.inject({
        method: 'POST',
        url: opsUrl(`/api/admin/games/${slug}/release-owner`),
        headers: opsHeaders(uid),
        payload: { handle },
      });
    const get = async (url: string, uid = 'g:ada') => app.inject({ url, headers: as(uid) });
    return { store, assign, get };
  }

  it('makes the release a real game of the account', async () => {
    const { store, assign, get } = await setup();
    expect((await get('/api/creators/ada')).json().games).toEqual([]);
    expect((await get('/api/games/demo/landing/status')).statusCode).toBe(404);

    expect((await assign('demo', 'ada')).json()).toMatchObject({ ok: true, created: true });
    expect(await store.getGameAccess('demo')).toMatchObject({ ownerUid: 'g:ada', accessRevision: 1 });
    const entry = { slug: 'demo', creatorHandle: 'ada', standalone: true };
    expect((await get('/api/creators/ada')).json().games).toMatchObject([entry]);
    expect((await get('/api/catalog')).json()).toMatchObject([entry, { slug: 'repo-game' }]);
    expect((await get('/api/games/demo/page')).json()).toMatchObject({ creator: { handle: 'ada' }, entry });
    expect((await get('/api/games/demo/landing/status')).statusCode).toBe(200);
    expect((await get('/api/games/demo/landing/status', 'g:grace')).statusCode).toBe(404);
    expect((await get('/api/me/studio')).statusCode).toBe(200);
    expect((await get('/api/submissions/mine')).json().submissions).toEqual([]);
  });

  it('is operator only and never replaces an owner', async () => {
    const { store, assign } = await setup();
    expect((await assign('demo', 'ada', 'g:ada')).statusCode).toBe(404);
    expect((await assign('repo-game', 'ada')).json()).toEqual({ error: 'not_a_standalone_release' });
    expect((await assign('demo', 'nobody')).statusCode).toBe(404);
    expect(await store.getGameAccess('demo')).toBeNull();
    await assign('demo', 'ada');
    expect((await assign('demo', 'ada')).json()).toMatchObject({ created: false });
    expect((await assign('demo', 'grace')).json()).toEqual({ error: 'already_owned' });
    expect((await store.getGameAccess('demo'))?.ownerUid).toBe('g:ada');
  });

  it('moves the byline as soon as a transfer completes', async () => {
    const { store, assign, get } = await setup();
    await assign('demo', 'ada');
    expect((await get('/api/catalog')).json()[0]).toMatchObject({ creatorHandle: 'ada' });

    const at = new Date().toISOString();
    const invite = await store.createGameTransferInvitation('demo', 'g:ada', 'g:grace', 1, at);
    if (typeof invite === 'string') throw new Error(invite);
    await store.beginGameTransferSettlement('demo', 'g:grace', at, invite.invitationId, 0);
    const incoming = await get('/api/me/transfers/incoming', 'g:grace');
    expect(incoming.json().settled).toEqual(['demo']);
    expect((await get('/api/catalog')).json()[0]).toMatchObject({ creatorHandle: 'grace' });
  });
});
