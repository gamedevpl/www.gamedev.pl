import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import type { CreatorStudioGame } from './creator-studio.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';
const submissionTokenSecret = 'test-submission-secret';
const today = new Date().toISOString().slice(0, 10);

function authHeaders(uid: string) {
  return { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` };
}

describe('GET /api/me/studio takenDown', () => {
  let store: InMemoryStore;

  beforeEach(async () => {
    store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:creator' });
  });

  it('marks a taken-down game, without any moderation detail', async () => {
    await store.createSubmission(30, 'g:creator', 'Pulled Game');
    await store.setSubmissionSlug(30, 'pulled-game');
    await store.setModerationBlocked(30, `${today}T09:00:00.000Z`);
    await new Promise((resolve) => setTimeout(resolve, 2));
    // A later round on the same slug is still taken down.
    await store.createSubmission(31, 'g:creator', 'Pulled Game');
    await store.setSubmissionSlug(31, 'pulled-game');
    await new Promise((resolve) => setTimeout(resolve, 2));
    await store.createSubmission(32, 'g:creator', 'Fine Game');
    await store.setSubmissionSlug(32, 'fine-game');

    const app = await buildApp({ store, sessionSecret, submissionRoutes: { submissionTokenSecret } });
    const res = await app.inject({ method: 'GET', url: '/api/me/studio', headers: authHeaders('g:creator') });

    const games = (res.json() as { games: CreatorStudioGame[] }).games;
    expect(games.find((game) => game.slug === 'pulled-game')?.takenDown).toBe(true);
    expect(games.find((game) => game.slug === 'fine-game')).not.toHaveProperty('takenDown');
    expect(res.body).not.toContain('moderationBlockedAt');
    expect(res.body).not.toContain(`${today}T09:00:00.000Z`);

    await app.close();
  });
});
