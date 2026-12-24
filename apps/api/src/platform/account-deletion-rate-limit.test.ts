import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from './auth.js';
import { InMemoryStore } from './store.js';

const sessionSecret = 'dev-session-secret-change-me';

describe('account deletion request limit', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  it('limits how often one account can ask', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:leaver' });
    const app = await buildApp({ store, sessionSecret });
    apps.push(app);
    const headers = { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken('g:leaver', sessionSecret)}` };
    const codes: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      codes.push((await app.inject({ method: 'DELETE', url: '/api/me/account', headers, payload: {} })).statusCode);
    }
    expect(codes).toEqual([400, 400, 400, 400, 400, 429]);
  });
});
