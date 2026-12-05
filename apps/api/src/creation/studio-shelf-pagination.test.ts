import { expect, it } from 'vitest';
import type { StudioGamesResponse } from '@gamedevpl/contract';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';

it('pages the authorized shelf in order, even when a deep link appended an older game', async () => {
  const store = new InMemoryStore();
  const uid = 'g:shelf';
  await store.upsertUser({ uid });
  for (let id = 1; id <= 104; id++) {
    await store.createSubmission(id, uid, 'Same title');
    await store.setSubmissionSlug(id, `game-${id}`);
  }
  await store.createSubmission(200, 'g:someone-else', 'Private game');
  const sessionSecret = 'studio-shelf-pagination-session';
  const app = await buildApp({ store, sessionSecret, submissionRoutes: { submissionTokenSecret: 'shelf-token-test' } });
  try {
    const read = async (query: string) => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/me/studio?' + query,
        headers: { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` },
      });
      expect(response.statusCode).toBe(200);
      return response.json<StudioGamesResponse>();
    };
    const first = await read('game=game-1');
    expect(first.totalGames).toBe(104);
    expect(first.games).toHaveLength(51);
    expect(first.games.at(-1)?.slug).toBe('game-1');
    const second = await read('after=' + encodeURIComponent(first.nextCursor!));
    expect(second.games).toHaveLength(50);
    const last = await read('after=' + encodeURIComponent(second.nextCursor!));
    expect(last.nextCursor).toBeNull();
    const rows = [...first.games.slice(0, -1), ...second.games, ...last.games];
    expect(rows.map((game) => game.slug)).toEqual(Array.from({ length: 104 }, (_, i) => `game-${104 - i}`));
  } finally {
    await app.close();
  }
});
