import { afterEach, describe, expect, it } from 'vitest';
import type { SecurityNoticeEvent } from '../notifications/security-notify.js';
import { TRANSFER_SETTLE_MS } from '../store/records/game-transfer.js';
import {
  appFactory,
  authCookie,
  expireCancelWindow,
  offerId,
  ownedGameWithRecipientCode,
} from './game-transfer-routes.harness.js';

// The accepted handover waits out a cancel window before ownership moves.

describe('transfer cancel window', () => {
  const { appWith, closeAll } = appFactory();
  afterEach(closeAll);

  async function acceptedOffer() {
    const { store, code } = await ownedGameWithRecipientCode();
    const notices: SecurityNoticeEvent[] = [];
    const app = await appWith(store, {
      settleMs: undefined,
      notifyOwner: async (e: SecurityNoticeEvent) => void notices.push(e),
    });
    const offered = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: code },
    });
    expect(offered.statusCode).toBe(200);
    const accepted = await app.inject({
      method: 'POST',
      url: '/api/me/transfers/sky/accept',
      headers: { cookie: authCookie('g:grace') },
      payload: { invitationId: await offerId(store, 'sky') },
    });
    return { store, app, notices, accepted, code };
  }

  it('accepting starts a 24 h window and moves nothing yet', async () => {
    const { store, accepted, notices } = await acceptedOffer();
    expect(accepted.statusCode).toBe(200);
    const transfer = accepted.json().transfer;
    expect(transfer.status).toBe('settling');
    const window = Date.parse(transfer.effectiveAt) - Date.now();
    expect(window).toBeGreaterThan(TRANSFER_SETTLE_MS - 60_000);
    expect(window).toBeLessThanOrEqual(TRANSFER_SETTLE_MS);
    expect((await store.getGameAccess('sky'))?.ownerUid).toBe('g:ada');
    expect(notices.map((n) => [n.uid, n.event])).toEqual([
      ['g:ada', 'transfer_offered'],
      ['g:ada', 'transfer_accepted'],
    ]);
    expect(notices[1].when).toMatch(/UTC$/);
  });

  it('the recipient still sees the settling handover in their inbox', async () => {
    const { app } = await acceptedOffer();
    const incoming = await app.inject({
      method: 'GET',
      url: '/api/me/transfers/incoming',
      headers: { cookie: authCookie('g:grace') },
    });
    expect(incoming.json().transfers).toEqual([expect.objectContaining({ slug: 'sky', status: 'settling' })]);
    // A cached second read must keep the settling row.
    const again = await app.inject({
      method: 'GET',
      url: '/api/me/transfers/incoming',
      headers: { cookie: authCookie('g:grace') },
    });
    expect(again.json().transfers).toEqual([expect.objectContaining({ slug: 'sky', status: 'settling' })]);
  });

  it('a stale cached handover never shows its replacement to the old recipient', async () => {
    const { store, code } = await ownedGameWithRecipientCode();
    let clock = Date.now();
    const app = await appWith(store, { settleMs: undefined, now: () => clock });
    const grace = { cookie: authCookie('g:grace') };
    await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: code },
    });
    const id = await offerId(store, 'sky');
    await app.inject({
      method: 'POST',
      url: '/api/me/transfers/sky/accept',
      headers: grace,
      payload: { invitationId: id },
    });
    const first = await app.inject({ method: 'GET', url: '/api/me/transfers/incoming', headers: grace });
    expect(first.json().transfers).toHaveLength(1);
    // Cancelled and re-offered elsewhere, bypassing this instance's cache.
    const at = new Date(clock).toISOString();
    expect(await store.cancelGameTransferInvitation('sky', 'g:ada', at, id)).not.toBeNull();
    await store.upsertUser({ uid: 'g:bob' });
    const revision = (await store.getGameAccess('sky'))!.accessRevision;
    expect(await store.createGameTransferInvitation('sky', 'g:ada', 'g:bob', revision, at)).toMatchObject({
      recipientUid: 'g:bob',
    });
    clock += TRANSFER_SETTLE_MS + 60_000;
    const late = await app.inject({ method: 'GET', url: '/api/me/transfers/incoming', headers: grace });
    expect(late.json()).toEqual({ transfers: [], settled: [] });
  });

  it('trashing the game during the window ends the handover', async () => {
    const { store } = await acceptedOffer();
    await store.gameTrash.change('sky', 'g:ada', 'trash', new Date().toISOString());
    expect((await store.getActiveGameTransfer('sky', new Date().toISOString()))?.status).toBe('cancelled');
    expect(await store.acceptGameTransferInvitation('sky', 'g:grace', new Date().toISOString())).toBeNull();
    expect((await store.getGameAccess('sky'))?.ownerUid).not.toBe('g:grace');
  });

  it('the old owner can cancel inside the window', async () => {
    const { store, app } = await acceptedOffer();
    const cancel = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer/cancel',
      headers: { cookie: authCookie('g:ada') },
      payload: { invitationId: await offerId(store, 'sky') },
    });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json().transfer.status).toBe('cancelled');
    await expireCancelWindow(store, 'sky');
    await app.inject({
      method: 'GET',
      url: '/api/me/studio/games/sky/transfer',
      headers: { cookie: authCookie('g:grace') },
    });
    expect((await store.getGameAccess('sky'))?.ownerUid).toBe('g:ada');
  });

  it('a new offer waits while one is settling', async () => {
    const { store, app } = await acceptedOffer();
    await store.upsertUser({ uid: 'g:bea' });
    const other = (await store.ensureRecipientCode('g:bea', new Date().toISOString()))!;
    const again = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer',
      headers: { cookie: authCookie('g:ada') },
      payload: { recipientCode: other },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('busy');
  });

  it('completes on the first read after the window and tells the old owner', async () => {
    const { store, app, notices } = await acceptedOffer();
    await expireCancelWindow(store, 'sky');
    const read = await app.inject({
      method: 'GET',
      url: '/api/me/transfers/incoming',
      headers: { cookie: authCookie('g:grace') },
    });
    expect(read.json()).toEqual({ transfers: [], settled: ['sky'] });
    expect((await store.getGameAccess('sky'))?.ownerUid).toBe('g:grace');
    expect(notices.at(-1)).toMatchObject({ uid: 'g:ada', event: 'transfer_completed' });

    const late = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer/cancel',
      headers: { cookie: authCookie('g:ada') },
      payload: { invitationId: await offerId(store, 'sky') },
    });
    expect(late.statusCode).toBe(404);
  });

  it('a due handover that cannot be cancelled any more is not cancellable', async () => {
    const { store, app } = await acceptedOffer();
    await expireCancelWindow(store, 'sky');
    const late = await app.inject({
      method: 'POST',
      url: '/api/me/studio/games/sky/transfer/cancel',
      headers: { cookie: authCookie('g:ada') },
      payload: { invitationId: await offerId(store, 'sky') },
    });
    expect(late.statusCode).toBe(404);
  });

  it('a recipient who becomes ineligible in the window frees the slug', async () => {
    const { store, app } = await acceptedOffer();
    await store.upsertUser({ uid: 'g:grace', tier: 'blocked' });
    await expireCancelWindow(store, 'sky');
    const read = await app.inject({
      method: 'GET',
      url: '/api/me/studio/games/sky/transfer',
      headers: { cookie: authCookie('g:ada') },
    });
    expect(read.json().transfer.status).toBe('cancelled');
    expect((await store.getGameAccess('sky'))?.ownerUid).toBe('g:ada');
  });
});
