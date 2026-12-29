import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../platform/store.js';
import { memberKey } from '../platform/game-access-permissions.js';

const sessionSecret = 'dev-session-secret-change-me';
const AT = '2026-01-01T00:00:00.000Z';

function authCookie(uid: string): string {
  return `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}`;
}

describe('game editor invite routes', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function party() {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:ada' });
    await store.upsertUser({ uid: 'g:bea' });
    await store.upsertUser({ uid: 'g:cal' });
    await store.upsertUser({ uid: 'g:dana' });
    await store.updateCreatorProfile('g:ada', { profileName: 'Ada' });
    await store.updateCreatorProfile('g:bea', { profileName: 'Bea' });
    await store.updateCreatorProfile('g:cal', { profileName: 'Cal' });
    await store.updateCreatorProfile('g:dana', { profileName: 'Dana' });
    await store.ensureGameAccess('sky', 'g:ada', AT, AT);
    const beaCode = (await store.ensureRecipientCode('g:bea', AT))!;
    const calCode = (await store.ensureRecipientCode('g:cal', AT))!;
    const app = await buildApp({ store, sessionSecret });
    apps.push(app);
    return { store, app, beaCode, calCode };
  }

  it('a malformed slug is refused before it reaches the store', async () => {
    const { app, beaCode } = await party();
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/Bad_Slug/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    expect(res.statusCode).toBe(400);
  });

  it('the owner invites by recipient code and never leaks uids', async () => {
    const { app, beaCode } = await party();
    const res = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().invite).toMatchObject({ slug: 'sky', status: 'pending', you: 'sender' });
    expect(res.json().invite.inviteId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(res.json().invite.counterparty).toEqual({ profileName: 'Bea' });
    expect(res.json().invite.memberKey).toBe(memberKey('sky', 'g:bea'));
    const body = JSON.stringify(res.json());
    expect(body).not.toContain('g:ada');
    expect(body).not.toContain('g:bea');
  });

  it('an editor cannot invite, and a stranger cannot list members', async () => {
    const { store, app, beaCode } = await party();
    await store.createEditorInvitation('sky', 'g:ada', 'g:bea', AT, beaCode);
    await store.acceptEditorInvitation('sky', 'g:bea', AT, (await store.getEditorInvite('sky', 'g:bea', AT))!.inviteId);

    const invite = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:bea') },
      payload: { recipientCode: (await store.ensureRecipientCode('g:cal', AT))! },
    });
    expect(invite.statusCode).toBe(403);
    expect(invite.json().error).toBe('not_owner');

    const strangers = await app.inject({
      method: 'GET',
      url: '/api/me/studio/games/sky/editors',
      headers: { cookie: authCookie('g:dana') },
    });
    expect(strangers.statusCode).toBe(403);
  });

  it('cannot invite yourself, and a duplicate pending invite is busy', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:ada' });
    await store.upsertUser({ uid: 'g:bea' });
    await store.ensureGameAccess('sky', 'g:ada', AT, AT);
    const selfCode = (await store.ensureRecipientCode('g:ada', AT))!;
    const beaCode = (await store.ensureRecipientCode('g:bea', AT))!;
    const app = await buildApp({ store, sessionSecret });
    apps.push(app);

    const self = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: selfCode },
    });
    expect(self.statusCode).toBe(400);
    expect(self.json().error).toBe('cannot_invite_self');

    await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    const again = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('busy');
  });

  it('incoming invites are listed for a user with no games of their own', async () => {
    const { app, beaCode } = await party();
    await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });

    const incoming = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(incoming.statusCode).toBe(200);
    expect(incoming.json().invites).toHaveLength(1);
    expect(incoming.json().invites[0].you).toBe('recipient');
    expect(JSON.stringify(incoming.json())).not.toContain('g:ada');
  });

  it('accept, reject, cancel, remove and leave cover the membership loop', async () => {
    const { store, app, beaCode, calCode } = await party();

    const beaInvite = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${beaInvite.json().invite.inviteId}/accept`,
      headers: { cookie: authCookie('g:bea') },
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().invite.status).toBe('accepted');

    const calInvite = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: calCode },
    });
    const rejected = await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${calInvite.json().invite.inviteId}/reject`,
      headers: { cookie: authCookie('g:cal') },
    });
    expect(rejected.json().invite.status).toBe('rejected');

    const calAgain = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: calCode },
    });
    const cancelled = await app.inject({
      method: 'POST',
      url: `/api/me/studio/games/sky/editors/invites/${calAgain.json().invite.inviteId}/cancel`,
      headers: { cookie: authCookie('g:ada') },
    });
    expect(cancelled.json().invite.status).toBe('cancelled');

    const members = await app.inject({
      method: 'GET',
      url: '/api/me/studio/games/sky/editors',
      headers: { cookie: authCookie('g:ada') },
    });
    expect(members.json().viewerRole).toBe('owner');
    expect(members.json().editors).toHaveLength(1);

    const removed = await app.inject({
      method: 'POST',
      url: `/api/me/studio/games/sky/editors/${memberKey('sky', 'g:bea')}/remove`,
      headers: { cookie: authCookie('g:ada') },
    });
    expect(removed.statusCode).toBe(200);

    await store.createEditorInvitation('sky', 'g:ada', 'g:cal', AT, calCode);
    await store.acceptEditorInvitation('sky', 'g:cal', AT, (await store.getEditorInvite('sky', 'g:cal', AT))!.inviteId);
    const left = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/leave',
      headers: { cookie: authCookie('g:cal') },
    });
    expect(left.statusCode).toBe(200);
    const ownerLeave = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/leave',
      headers: { cookie: authCookie('g:ada') },
    });
    expect(ownerLeave.statusCode).toBe(403);
  });

  it('a notify failure does not undo a saved invite', async () => {
    const { store, app, beaCode } = await party();
    vi.spyOn(store, 'createNotification').mockRejectedValue(new Error('mailer down'));

    const res = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    expect(res.statusCode).toBe(200);
    expect(await store.getEditorInvite('sky', 'g:bea', new Date().toISOString())).toMatchObject({
      status: 'pending',
    });
  });

  it('caches the incoming inbox across polls and drops it on reject', async () => {
    const { store, app, beaCode } = await party();
    const listSpy = vi.spyOn(store, 'listPendingEditorInvitesForRecipient');

    await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });

    const first = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(first.json().invites).toHaveLength(1);
    expect(listSpy).toHaveBeenCalledTimes(1);

    const second = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(second.json().invites).toHaveLength(1);
    expect(listSpy).toHaveBeenCalledTimes(1);

    await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${first.json().invites[0].inviteId}/reject`,
      headers: { cookie: authCookie('g:bea') },
    });
    const after = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(after.json().invites).toHaveLength(0);
  });

  it('a replayed accept after cancel does not join the replacement invite', async () => {
    const { app, beaCode } = await party();
    const first = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    const firstId = first.json().invite.inviteId as string;
    await app.inject({
      method: 'POST',
      url: `/api/me/studio/games/sky/editors/invites/${firstId}/cancel`,
      headers: { cookie: authCookie('g:ada') },
    });
    const second = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    const replay = await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${firstId}/accept`,
      headers: { cookie: authCookie('g:bea') },
    });
    expect(replay.statusCode).toBe(404);
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${second.json().invite.inviteId}/accept`,
      headers: { cookie: authCookie('g:bea') },
    });
    expect(accepted.statusCode).toBe(200);
  });

  it('an invite to someone who blocks the sender answers the same and is never delivered', async () => {
    const { store, app, beaCode, calCode } = await party();
    await store.blockContributor({ ownerUid: 'g:bea', blockedUid: 'g:ada', createdAt: AT });
    const notify = vi.spyOn(store, 'createNotification');
    const invite = (recipientCode: string) =>
      app.inject({
        method: 'POST',
        url: '/api/me/studio/games/sky/editors/invites',
        headers: { cookie: authCookie('g:ada') },
        payload: { recipientCode },
      });

    const blocked = await invite(beaCode);
    const normal = await invite(calCode);
    expect(blocked.statusCode).toBe(normal.statusCode);
    expect(Object.keys(blocked.json().invite).sort()).toEqual(Object.keys(normal.json().invite).sort());
    expect(blocked.json().invite).toMatchObject({ status: 'pending', you: 'sender' });
    const notified = notify.mock.calls.map(([uid]) => uid);
    expect(notified).toContain('g:cal');
    expect(notified).not.toContain('g:bea');

    const inbox = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(inbox.json().invites).toEqual([]);
    const accept = await app.inject({
      method: 'POST',
      url: `/api/me/editor-invites/${blocked.json().invite.inviteId}/accept`,
      headers: { cookie: authCookie('g:bea') },
    });
    expect(accept.statusCode).toBe(404);
  });

  it('blocking the sender hides an invite that is already pending', async () => {
    const { store, app, beaCode } = await party();
    await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/editors/invites',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: beaCode },
    });
    const inbox = () =>
      app.inject({ method: 'GET', url: '/api/me/editor-invites/incoming', headers: { cookie: authCookie('g:bea') } });
    expect((await inbox()).json().invites).toHaveLength(1);

    const block = await app.inject({
      method: 'POST',
      url: '/api/me/contributor-blocks',
      headers: { cookie: authCookie('g:bea') },
      payload: { uid: 'g:ada' },
    });
    expect(block.statusCode).toBe(200);
    expect((await inbox()).json().invites).toEqual([]);

    await store.unblockContributor('g:bea', 'g:ada');
    expect((await inbox()).json().invites).toHaveLength(1);
  });

  it('the recipient blocks the sender from an invite, which ends rejected', async () => {
    const { store, app, beaCode } = await party();
    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/me/studio/games/sky/editors/invites',
        headers: { cookie: authCookie('g:ada') },
        payload: { recipientCode: beaCode },
      });
    const inviteId = (await send()).json().invite.inviteId as string;
    const block = (uid: string) =>
      app.inject({
        method: 'POST',
        url: `/api/me/editor-invites/${inviteId}/block`,
        headers: { cookie: authCookie(uid) },
      });

    expect((await block('g:cal')).statusCode).toBe(404);
    expect((await block('g:ada')).statusCode).toBe(404);
    const done = await block('g:bea');
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ ok: true });
    expect((await block('g:bea')).statusCode).toBe(404);

    const senderView = await app.inject({
      method: 'GET',
      url: '/api/me/studio/games/sky/editors',
      headers: { cookie: authCookie('g:ada') },
    });
    expect(senderView.json().invites).toEqual([]);
    expect(JSON.stringify(senderView.json())).not.toContain('block');
    expect(await store.isContributorBlocked('g:bea', 'g:ada')).toBe(true);
    const blocks = await app.inject({
      method: 'GET',
      url: '/api/me/contributor-blocks',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(blocks.json().blocks.map((row: { blockedUid: string }) => row.blockedUid)).toEqual(['g:ada']);

    const notify = vi.spyOn(store, 'createNotification');
    const again = await send();
    expect(again.statusCode).toBe(200);
    expect(again.json().invite).toMatchObject({ status: 'pending', you: 'sender' });
    expect(notify.mock.calls.map(([uid]) => uid)).not.toContain('g:bea');
    const inbox = await app.inject({
      method: 'GET',
      url: '/api/me/editor-invites/incoming',
      headers: { cookie: authCookie('g:bea') },
    });
    expect(inbox.json().invites).toEqual([]);
  });
});
