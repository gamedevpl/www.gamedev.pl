import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';

const sessionSecret = 'dev-session-secret-change-me';
const AT = '2026-01-01T00:00:00.000Z';

describe('submit request', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function party() {
    const store = new InMemoryStore();
    for (const uid of ['g:ada', 'g:bea', 'g:cal']) await store.upsertUser({ uid });
    await store.updateCreatorProfile('g:bea', { profileName: 'Bea' });
    await store.ensureGameAccess('sky', 'g:ada', AT, AT);
    const code = (await store.ensureRecipientCode('g:bea', AT))!;
    await store.createEditorInvitation('sky', 'g:ada', 'g:bea', AT, code);
    await store.acceptEditorInvitation('sky', 'g:bea', AT, (await store.getEditorInvite('sky', 'g:bea', AT))!.inviteId);
    const app = await buildApp({ store, sessionSecret });
    apps.push(app);
    const ask = (uid: string) =>
      app.inject({
        method: 'POST',
        url: '/api/me/studio/games/sky/submit-request',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` },
      });
    return { store, ask };
  }

  it('tells the owner once a day, with a link to the game', async () => {
    const { store, ask } = await party();
    expect((await ask('g:bea')).statusCode).toBe(200);
    expect((await ask('g:bea')).statusCode).toBe(200);
    const rows = await store.listNotifications('g:ada');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: 'share.submit_requested',
      link: '/studio/sky',
      params: { slug: 'sky', actorName: 'Bea' },
    });
  });

  it('is for editors only', async () => {
    const { store, ask } = await party();
    expect((await ask('g:ada')).statusCode).toBe(403);
    expect((await ask('g:cal')).statusCode).toBe(403);
    expect(await store.listNotifications('g:ada')).toHaveLength(0);
  });

  it('says so when the notice could not be written', async () => {
    const { store, ask } = await party();
    vi.spyOn(store, 'createNotification').mockRejectedValue(new Error('down'));
    expect((await ask('g:bea')).statusCode).toBe(502);
  });
});
