// A play link opens one draft, once, without a session.

import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { InMemoryStore } from '../platform/store.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { mintToken } from '../platform/submission-token.js';
import type { ContentChecker } from '../platform/moderation.js';
import type { GitHubClient } from '../catalog/github-client.js';
import type { GamesStore } from './games-store.js';
import { DRAFT_PLAY_HEADER } from '@gamedevpl/contract';
import {
  DRAFT_PLAY_CODE_TTL_MS,
  DRAFT_PLAY_GRANT_TTL_MS,
  DRAFT_PLAY_MINT_MAX,
  DRAFT_PLAY_MINT_WINDOW_MS,
  signDraftPlayGrant,
} from './draft-play-link.js';

const githubClient = {
  getIssueState: async () => ({ state: 'open' as const }),
  findLinkedPR: async () => null,
  createIssueComment: async () => ({ id: 1 }),
  updateIssueBody: async () => {},
  closeIssue: async () => {},
  getGameSources: async () => null,
  getGameMedia: async () => null,
  getCatalog: async () => [],
  getProgressNotes: async () => null,
  getRefSha: async () => null,
} as unknown as GitHubClient;

const allowAll: ContentChecker = {
  async check() {
    return { allowed: true };
  },
  async checkFields() {
    return { allowed: true };
  },
};

const secret = 'submission-secret';
const sessionSecret = 'dev-session-secret-change-me';
const OWNER = 'g:owner';
const STRANGER = 'g:stranger';
const A = { jobId: 1_000_101, slug: 'sky-dodge' };
const B = { jobId: 1_000_102, slug: 'moon-hop' };
const T0 = Date.parse('2026-12-23T01:00:00.000Z');

type App = Awaited<ReturnType<typeof buildApp>>;

function session(uid: string) {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

function grantOf(response: { statusCode: number; json: () => unknown }): string {
  if (response.statusCode !== 200) return '';
  return String((response.json() as { grant?: string }).grant ?? '');
}

describe('draft play link', () => {
  const apps: App[] = [];
  let clock = T0;

  afterEach(async () => {
    clock = T0;
    while (apps.length) await apps.pop()!.close();
  });

  async function setup(opts: { beta?: boolean } = {}) {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: OWNER });
    await store.upsertUser({ uid: STRANGER });
    for (const draft of [A, B]) {
      await store.createSubmission(draft.jobId, OWNER, draft.slug);
      await store.setSubmissionSlug(draft.jobId, draft.slug);
      await store.setSubmissionDeliveredVersion(draft.jobId, 'v1');
    }
    const gamesStore = {
      getDerivedArtifact: async (slug: string, version: string, name: string) =>
        name === 'bundle.html' ? Buffer.from(`<!doctype html><title>${slug} ${version}</title>`) : null,
      getManifest: async (_s: string, version: string) => ({
        version,
        deliveryMode: 'publish',
        gate: { green: true, ranAt: '2026-12-23T00:00:00.000Z' },
      }),
    } as unknown as GamesStore;
    const app = await buildApp({
      store,
      sessionSecret,
      contentChecker: allowAll,
      ...(opts.beta ? { betaAllowedUids: OWNER } : {}),
      submissionRoutes: {
        githubToken: 'token',
        githubClient,
        submissionTokenSecret: secret,
        gamesRepo: 'gamedevpl/www.gamedev.pl-games',
        agentChannel: { gamesStore },
        now: () => clock,
      },
    });
    apps.push(app);
    return { app, store };
  }

  function mint(app: App, jobId: number, uid = OWNER) {
    return app.inject({
      method: 'POST',
      url: `/api/submissions/${mintToken(jobId, secret)}/play-link`,
      headers: session(uid),
    });
  }

  function redeem(app: App, code: string, slug: string, headers: Record<string, string> = {}) {
    return app.inject({ method: 'POST', url: '/api/draft-play/redeem', payload: { code, slug }, headers });
  }

  function codeOf(url: string): string {
    return new URL(url).hash.replace(/^#play=/, '');
  }

  function play(app: App, slug: string, grant?: string) {
    return app.inject({
      method: 'GET',
      url: `/api/games/${slug}`,
      headers: grant ? { [DRAFT_PLAY_HEADER]: grant } : {},
    });
  }

  it('opens the owner draft once, through a fragment code and a grant for its game', async () => {
    const { app } = await setup();
    const minted = await mint(app, A.jobId);
    expect(minted.statusCode).toBe(200);
    expect(minted.headers['cache-control']).toBe('no-store');
    const { url, expiresAt } = minted.json() as { url: string; expiresAt: string };
    const parsed = new URL(url);
    // Fragment only: never in a server log or a Referer.
    expect(parsed.pathname).toBe(`/api/draft-play/open/${A.slug}`);
    expect(parsed.search).toBe('');
    expect(codeOf(url)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(expiresAt)).toBe(T0 + DRAFT_PLAY_CODE_TTL_MS);

    expect((await play(app, A.slug)).statusCode).toBe(404);
    const redeemed = await redeem(app, codeOf(url), A.slug);
    expect(redeemed.statusCode).toBe(200);
    expect(redeemed.headers['referrer-policy']).toBe('no-referrer');
    expect(redeemed.headers['cache-control']).toBe('no-store');
    // Hosting forwards only `__session`, so no cookie carries the grant.
    expect(redeemed.headers['set-cookie']).toBeUndefined();
    const body = redeemed.json() as { slug: string; grant: string; expiresAt: string };
    expect(body.slug).toBe(A.slug);
    expect(Date.parse(body.expiresAt)).toBe(T0 + DRAFT_PLAY_GRANT_TTL_MS);

    const served = await play(app, A.slug, body.grant);
    expect(served.statusCode).toBe(200);
    expect(served.headers['cache-control']).toBe('private, no-store');
    expect(served.json()).toMatchObject({ slug: A.slug, html: expect.stringContaining('sky-dodge v1') });
    // A refresh is just another read with the same grant.
    expect((await play(app, A.slug, body.grant)).statusCode).toBe(200);
  });

  it('refuses a play link for somebody else’s draft', async () => {
    const { app } = await setup();
    expect((await mint(app, A.jobId, STRANGER)).statusCode).toBe(403);
    const anonymous = await app.inject({
      method: 'POST',
      url: `/api/submissions/${mintToken(A.jobId, secret)}/play-link`,
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('refuses an expired code', async () => {
    const { app } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    clock = T0 + DRAFT_PLAY_CODE_TTL_MS + 1;
    const late = await redeem(app, codeOf(url), A.slug);
    expect(late.statusCode).toBe(404);
    expect(grantOf(late)).toBe('');
  });

  it('refuses a second use of the same code', async () => {
    const { app } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    expect((await redeem(app, codeOf(url), A.slug)).statusCode).toBe(200);
    const again = await redeem(app, codeOf(url), A.slug);
    expect(again.statusCode).toBe(404);
    expect(grantOf(again)).toBe('');
  });

  it('refuses a code for draft A presented for draft B, and burns it', async () => {
    const { app } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    expect((await redeem(app, codeOf(url), B.slug)).statusCode).toBe(404);
    expect((await redeem(app, codeOf(url), A.slug)).statusCode).toBe(404);
  });

  it('refuses a redemption posted from another site', async () => {
    const { app } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const forged = await redeem(app, codeOf(url), A.slug, { origin: 'https://evil.example' });
    expect(forged.statusCode).toBe(403);
    // The refused post did not spend the code.
    expect((await redeem(app, codeOf(url), A.slug)).statusCode).toBe(200);
  });

  it('limits how many links one person can mint', async () => {
    const { app } = await setup();
    for (let i = 0; i < DRAFT_PLAY_MINT_MAX; i += 1) {
      clock = T0 + i * 1000;
      expect((await mint(app, A.jobId)).statusCode).toBe(200);
    }
    expect((await mint(app, A.jobId)).statusCode).toBe(429);
    clock = T0 + DRAFT_PLAY_MINT_WINDOW_MS + DRAFT_PLAY_MINT_MAX * 1000;
    expect((await mint(app, A.jobId)).statusCode).toBe(200);
  });

  it('the grant opens nothing but its own draft', async () => {
    const { app } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const grant = grantOf(await redeem(app, codeOf(url), A.slug));

    expect((await play(app, B.slug, grant)).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { [DRAFT_PLAY_HEADER]: grant } })).statusCode,
    ).toBe(401);
    const token = mintToken(A.jobId, secret);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/submissions/${token}/preview`,
          headers: { [DRAFT_PLAY_HEADER]: grant },
        })
      ).statusCode,
    ).toBe(401);
    const share = await app.inject({
      method: 'POST',
      url: `/api/submissions/${token}/share`,
      headers: { [DRAFT_PLAY_HEADER]: grant },
      payload: { shared: true },
    });
    expect(share.statusCode).toBe(401);
  });

  it('a forged or re-targeted grant opens nothing', async () => {
    const { app } = await setup();
    const claims = { j: B.jobId, s: B.slug, v: 'v1', u: OWNER, e: T0 + 60_000 };
    const forged = signDraftPlayGrant(claims, 'wrong-secret');
    expect((await play(app, B.slug, forged)).statusCode).toBe(404);
    // Validly signed for A, presented on B's address.
    const retargeted = signDraftPlayGrant({ ...claims, j: A.jobId, s: A.slug }, secret);
    expect((await play(app, B.slug, retargeted)).statusCode).toBe(404);
    // A signed stranger's uid still has to own the draft.
    const stranger = signDraftPlayGrant({ ...claims, u: STRANGER }, secret);
    expect((await play(app, B.slug, stranger)).statusCode).toBe(404);
  });

  it('the grant stops working after two hours or once the draft is abandoned', async () => {
    const { app, store } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const grant = grantOf(await redeem(app, codeOf(url), A.slug));
    clock = T0 + DRAFT_PLAY_GRANT_TTL_MS + 1;
    expect((await play(app, A.slug, grant)).statusCode).toBe(404);

    clock = T0;
    const second = (await mint(app, A.jobId)).json() as { url: string };
    const fresh = grantOf(await redeem(app, codeOf(second.url), A.slug));
    expect((await play(app, A.slug, fresh)).statusCode).toBe(200);
    await store.setSubmissionAbandoned(A.jobId, new Date(T0).toISOString());
    expect((await play(app, A.slug, fresh)).statusCode).toBe(404);
  });

  it('stays pinned to the version it was minted for', async () => {
    const { app, store } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const grant = grantOf(await redeem(app, codeOf(url), A.slug));
    await store.setSubmissionDeliveredVersion(A.jobId, 'v2');
    expect((await play(app, A.slug, grant)).json()).toMatchObject({ html: expect.stringContaining('sky-dodge v1') });
  });
  it('lands on a page no service worker caches, past the closed-beta wall', async () => {
    const { app } = await setup({ beta: true });
    const landing = await app.inject({ method: 'GET', url: `/api/draft-play/open/${A.slug}` });
    // No web build here: hands over to the SPA route, fragment included.
    expect(landing.statusCode).toBe(302);
    expect(landing.headers.location).toBe(`/embed/${A.slug}`);
    expect(landing.headers['cache-control']).toBe('no-store');
    expect((await app.inject({ method: 'GET', url: '/api/draft-play/open/-bad' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/api/draft-play/open/${A.slug}` })).statusCode).toBe(401);
  });

  it('passes the closed-beta wall for its own draft only', async () => {
    const { app } = await setup({ beta: true });
    expect((await play(app, A.slug)).statusCode).toBe(401);
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const redeemed = await redeem(app, codeOf(url), A.slug);
    expect(redeemed.statusCode).toBe(200);
    const grant = grantOf(redeemed);
    expect((await play(app, A.slug, grant)).statusCode).toBe(200);
    expect((await play(app, B.slug, grant)).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: `/api/games/${A.slug}/votes`, headers: { [DRAFT_PLAY_HEADER]: grant } }))
        .statusCode,
    ).toBe(401);
    const junk = 'junk';
    expect((await play(app, A.slug, junk)).statusCode).toBe(401);
  });

  it('plays its pinned version even when a newer build is shared', async () => {
    const { app, store } = await setup();
    const { url } = (await mint(app, A.jobId)).json() as { url: string };
    const grant = grantOf(await redeem(app, codeOf(url), A.slug));
    await store.setSubmissionDeliveredVersion(A.jobId, 'v2');
    await store.setDraftShared(A.jobId, new Date(T0).toISOString());
    expect((await play(app, A.slug)).json()).toMatchObject({ html: expect.stringContaining('sky-dodge v2') });
    expect((await play(app, A.slug, grant)).json()).toMatchObject({ html: expect.stringContaining('sky-dodge v1') });
  });
  it('counts redeemed links against the mint limit', async () => {
    const { app } = await setup();
    for (let i = 0; i < DRAFT_PLAY_MINT_MAX; i += 1) {
      const { url } = (await mint(app, A.jobId)).json() as { url: string };
      expect((await redeem(app, codeOf(url), A.slug)).statusCode).toBe(200);
    }
    expect((await mint(app, A.jobId)).statusCode).toBe(429);
  });
});
