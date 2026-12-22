import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { isKnownSpaShellPath } from '../platform/spa-paths.js';
import { InMemoryStore } from '../platform/store.js';
import type { CreatorStudioGame } from './creator-studio.js';

const sessionSecret = 'dev-session-secret-change-me';
const submissionTokenSecret = 'test-submission-secret';

function authHeaders(uid: string) {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

describe('Studio UX polish API contracts', () => {
  let store: InMemoryStore;

  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:creator' });
  });

  it('recognises /studio/:game/details/:tab paths as known SPA routes and rejects unknown tabs', () => {
    for (const tab of ['overview', 'stats', 'versions', 'landing', 'cli', 'team', 'settings']) {
      expect(isKnownSpaShellPath(`/studio/tok-abc/details/${tab}`)).toBe(true);
    }
    expect(isKnownSpaShellPath('/studio/tok-abc/details/unknown')).toBe(false);
    expect(isKnownSpaShellPath('/studio/tok-abc/details/stats/extra')).toBe(false);
  });

  it('returns lastActivityAt reflecting the latest timestamp across createdAt and stateSince', async () => {
    await store.createSubmission(42, 'g:creator', 'Drift Lab');
    await store.setSubmissionSlug(42, 'drift-lab');
    const later = '2026-12-22T15:30:00.000Z';
    await store.setSubmissionNotifiedStatus(42, 'building');
    const tip = await store.getSubmission(42);
    if (tip) tip.stateSince = later;

    const app = await buildApp({
      store,
      sessionSecret,
      submissionRoutes: { submissionTokenSecret },
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/me/studio',
      headers: authHeaders('g:creator'),
    });
    expect(res.statusCode).toBe(200);
    const games = (res.json() as { games: CreatorStudioGame[] }).games;
    expect(games[0]?.lastActivityAt).toBeDefined();
    expect(Date.parse(games[0]!.lastActivityAt!)).toBeGreaterThanOrEqual(Date.parse(later));
    await app.close();
  });
});
