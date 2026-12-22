import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import type { GamesStore } from '../delivery/games-store.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';
const AT = '2026-12-20T00:00:00.000Z';
const SLUG = 'garden-gather';

function authHeaders(uid: string) {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

const EDITOR_JSON = JSON.stringify({
  version: 1,
  params: { speed: { type: 'int', min: 1, max: 10, default: 5, label: { en: 'Speed', pl: 'Prędkość' } } },
  content: {},
});

const SOURCES: Record<string, string> = {
  'SPEC.md': '---\ntitle: Test\n---\nbody',
  'GAME.json': JSON.stringify({
    engine: { modules: ['drawing', 'gfx', 'audio', 'editor'] },
    howToPlay: { goal: { en: 'Win', pl: 'Wygraj' }, hint: { en: 'Play', pl: 'Graj' } },
  }),
  'EDITOR.json': EDITOR_JSON,
  'game.ts': 'export const x = 1;',
  'game/editor-content.ts': '// generated',
  'style.css': 'body{}',
  'TRACE.json': '{"samples":[]}',
  'PLAYTEST.json': '{"expectProgress":["round-start"]}',
  'CAPTURE.json': '{"script":[]}',
  'ACCEPTANCE.json': '{"objective":"x","achieved":[]}',
};

function stubGamesStore(): GamesStore {
  return {
    putCandidateSources: async () => ({ version: 'v2-editor', manifest: {} as never }),
    getManifest: async (_slug: string, version: string) =>
      version === 'v1'
        ? {
            slug: SLUG,
            version: 'v1',
            createdAt: AT,
            jobId: 1,
            engineRef: 'abc1234',
            sourceFiles: Object.keys(SOURCES),
          }
        : null,
    getSourceFile: async (_slug: string, version: string, path: string) =>
      version === 'v1' ? (SOURCES[path] ?? null) : null,
    putGateResult: async () => {},
    putDerivedArtifact: async () => {},
    getDerivedArtifact: async () => null,
    getKitRegistry: async () => null,
  } as unknown as GamesStore;
}

describe('POST /api/me/games/:slug/editor/publish permissions', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  it('refuses an editor immediately with 403 only_owner_can_publish instead of 409 stale_owner', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:owner' });
    await store.upsertUser({ uid: 'g:editor' });
    const jobId = await store.allocateJobId();
    await store.createSubmission(jobId, 'g:owner', 'Garden Gather');
    await store.setSubmissionSlug(jobId, SLUG);
    await store.setSubmissionDeliveredVersion(jobId, 'v1');
    await store.ensureGameAccess(SLUG, 'g:owner', AT, AT);
    const code = (await store.ensureRecipientCode('g:editor', AT))!;
    await store.createEditorInvitation(SLUG, 'g:owner', 'g:editor', AT, code);
    const invite = (await store.getEditorInvite(SLUG, 'g:editor', AT))!;
    await store.acceptEditorInvitation(SLUG, 'g:editor', AT, invite.inviteId);

    app = await buildApp({
      store,
      sessionSecret,
      submissionRoutes: {
        submissionTokenSecret: 'token-secret',
        agentChannel: {
          gamesStore: stubGamesStore(),
          onSourcesDelivered: () => ({ buildId: 'build-1' }),
        },
      },
    });

    // Editor can still save drafts cleanly.
    const draftRes = await app.inject({
      method: 'PUT',
      url: `/api/me/games/${SLUG}/editor/draft`,
      headers: authHeaders('g:editor'),
      payload: { content: { params: { speed: 7 } } },
    });
    expect(draftRes.statusCode).toBe(200);

    // Editor publish is refused upfront with 403 only_owner_can_publish.
    const publishRes = await app.inject({
      method: 'POST',
      url: `/api/me/games/${SLUG}/editor/publish`,
      headers: authHeaders('g:editor'),
    });
    expect(publishRes.statusCode).toBe(403);
    expect(publishRes.json()).toMatchObject({ error: 'only_owner_can_publish' });

    // Owner proceeds past permission check (reaches draft check -> 409, not 403).
    const ownerRes = await app.inject({
      method: 'POST',
      url: `/api/me/games/${SLUG}/editor/publish`,
      headers: authHeaders('g:owner'),
    });
    expect(ownerRes.statusCode).toBe(409);
    expect(ownerRes.json().error).toContain('no draft');
  });
});
