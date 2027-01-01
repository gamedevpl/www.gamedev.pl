import { describe, expect, it } from 'vitest';
import { FirestoreStore, InMemoryStore, type Store } from '../../platform/store.js';
import { fakeFirestore } from '../fake-firestore.js';

const AT = '2027-01-01T12:00:00.000Z';
const LATER = '2027-01-01T12:10:00.000Z';
const UID = 'g:buyer';

describe.each<[string, () => Store]>([
  ['InMemoryStore', () => new InMemoryStore()],
  ['FirestoreStore(fake)', () => new FirestoreStore(fakeFirestore().db)],
])('points ledger: %s', (_name, makeStore) => {
  async function funded(points = 4) {
    const store = makeStore();
    await store.points.credit({ id: 'tx-1', uid: UID, points, at: AT });
    return store;
  }

  it('starts everyone at nothing', async () => {
    expect(await makeStore().points.balance(UID)).toEqual({ available: 0, held: 0 });
  });

  it('credits a store transaction once, whoever replays it', async () => {
    const { points } = await funded();
    expect(await points.credit({ id: 'tx-1', uid: UID, points: 4, at: LATER })).toBe('duplicate');
    expect(await points.credit({ id: 'tx-1', uid: 'g:other', points: 4, at: LATER })).toBe('duplicate');
    expect(await points.balance(UID)).toEqual({ available: 4, held: 0 });
    expect(await points.balance('g:other')).toEqual({ available: 0, held: 0 });
  });

  it('spends a hold, and never gives it back afterwards', async () => {
    const { points } = await funded();
    expect(await points.hold({ id: 'round-1', uid: UID, points: 3, at: AT })).toEqual({
      ok: true,
      fresh: true,
      balance: { available: 1, held: 3 },
    });
    expect(await points.settle('round-1', 'spent', LATER)).toBe(true);
    expect(await points.settle('round-1', 'released', LATER)).toBe(false);
    expect(await points.balance(UID)).toEqual({ available: 1, held: 0 });
  });

  it('returns a released hold, which may be held again', async () => {
    const { points } = await funded();
    await points.hold({ id: 'round-1', uid: UID, points: 3, at: AT });
    await points.settle('round-1', 'released', LATER);
    expect(await points.balance(UID)).toEqual({ available: 4, held: 0 });
    expect(await points.hold({ id: 'round-1', uid: UID, points: 3, at: LATER })).toMatchObject({
      ok: true,
      fresh: true,
      balance: { available: 1, held: 3 },
    });
  });

  it('holds once per id, and not for somebody else', async () => {
    const { points } = await funded();
    await points.hold({ id: 'round-1', uid: UID, points: 1, at: AT });
    expect(await points.hold({ id: 'round-1', uid: UID, points: 1, at: LATER })).toMatchObject({ ok: true });
    expect(await points.hold({ id: 'round-1', uid: 'g:other', points: 1, at: LATER })).toMatchObject({ ok: false });
    expect(await points.balance(UID)).toEqual({ available: 3, held: 1 });
  });

  it('never lets racing holds overdraw the account', async () => {
    const { points } = await funded(4);
    const results = await Promise.all(['a', 'b', 'c'].map((id) => points.hold({ id, uid: UID, points: 3, at: AT })));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: 'insufficient' });
    expect(await points.balance(UID)).toEqual({ available: 1, held: 3 });
  });

  it('turns a refunded purchase into a debt that blocks new holds', async () => {
    const { points } = await funded(4);
    await points.hold({ id: 'round-1', uid: UID, points: 3, at: AT });
    await points.settle('round-1', 'spent', AT);
    expect(await points.refundPurchase('tx-1', LATER)).toBe(true);
    expect(await points.refundPurchase('tx-1', LATER)).toBe(false);
    expect(await points.balance(UID)).toEqual({ available: -3, held: 0 });

    await points.credit({ id: 'tx-2', uid: UID, points: 3, at: LATER });
    expect(await points.hold({ id: 'round-2', uid: UID, points: 1, at: LATER })).toMatchObject({ ok: false });
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses %s points', async (amount) => {
    const { points } = makeStore();
    await expect(points.credit({ id: 'tx', uid: UID, points: amount, at: AT })).rejects.toThrow(RangeError);
    await expect(points.hold({ id: 'h', uid: UID, points: amount, at: AT })).rejects.toThrow(RangeError);
  });

  it('forgets an erased account but still blocks its purchase from replaying', async () => {
    const store = await funded();
    await store.points.hold({ id: 'round-1', uid: UID, points: 1, at: AT });
    await store.deleteAccountIdentity(UID, LATER);

    expect(await store.points.balance(UID)).toEqual({ available: 0, held: 0 });
    expect(await store.points.settle('round-1', 'released', LATER)).toBe(false);
    expect(await store.points.credit({ id: 'tx-1', uid: 'g:new', points: 4, at: LATER })).toBe('duplicate');
    expect(await store.points.credit({ id: 'tx-9', uid: UID, points: 4, at: LATER })).toBe('refused');
    expect(await store.points.refundPurchase('tx-1', LATER)).toBe(true);
    expect(await store.points.balance(UID)).toEqual({ available: 0, held: 0 });
  });

  it.each(['settle', 'refund', 'hold'] as const)('leaves nothing behind when a %s overlaps erasure', async (kind) => {
    const store = await funded();
    await store.points.hold({ id: 'round-1', uid: UID, points: 3, at: AT });
    const overlap = {
      settle: () => store.points.settle('round-1', 'released', LATER),
      refund: () => store.points.refundPurchase('tx-1', LATER),
      hold: () => store.points.hold({ id: 'round-2', uid: UID, points: 1, at: LATER }),
    }[kind];

    await Promise.all([overlap(), store.deleteAccountIdentity(UID, LATER), overlap()]);
    await overlap();

    expect(await store.points.balance(UID)).toEqual({ available: 0, held: 0 });
  });

  it('refuses every write once the account is fenced, before its rows are gone', async () => {
    const store = await funded();
    await store.points.hold({ id: 'round-1', uid: UID, points: 3, at: AT });
    await store.beginAccountErasure(UID, LATER);

    expect(await store.points.settle('round-1', 'released', LATER)).toBe(false);
    expect(await store.points.hold({ id: 'round-2', uid: UID, points: 1, at: LATER })).toMatchObject({ ok: false });
    await store.points.refundPurchase('tx-1', LATER);
    expect(await store.points.balance(UID)).toEqual({ available: 1, held: 3 });
  });
});
