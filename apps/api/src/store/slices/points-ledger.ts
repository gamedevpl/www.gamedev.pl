import type { GuardedFirestore } from '../shelf-guard-firestore.js';
import {
  assertPoints,
  balanceOf,
  movedAccount,
  type CreditResult,
  type HoldResult,
  type PointsAccount,
  type PointsBalance,
  type PointsHold,
  type PointsPurchase,
} from '../records/points.js';
import { erasedInTransaction } from './erasure-fence.js';

const ACCOUNTS = 'pointsAccounts';
const PURCHASES = 'pointsPurchases';
const HOLDS = 'pointsHolds';
// Far above what the daily round cap lets stay open.
const MAX_OPEN_HOLDS = 500;

// What one operation reads before it writes anything.
interface Rows {
  account(uid: string): Promise<PointsAccount | undefined>;
  purchase(id: string): Promise<PointsPurchase | undefined>;
  hold(id: string): Promise<PointsHold | undefined>;
  erased(uid: string): Promise<boolean>;
  putAccount(row: PointsAccount): void;
  putPurchase(row: PointsPurchase): void;
  putHold(row: PointsHold): void;
}

export class PointsLedger {
  // Used without a database, by tests and local development.
  private accounts = new Map<string, PointsAccount>();
  private purchases = new Map<string, PointsPurchase>();
  private holds = new Map<string, PointsHold>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private db: GuardedFirestore | null = null,
    private erasedLocally: (uid: string) => boolean = () => false,
  ) {}

  async balance(uid: string): Promise<PointsBalance> {
    if (!this.db) return balanceOf(this.accounts.get(uid));
    return balanceOf((await this.db.collection(ACCOUNTS).doc(uid).get()).data() as PointsAccount | undefined);
  }

  // Call only with a transaction the store itself has verified.
  async credit(input: { id: string; uid: string; points: number; at: string }): Promise<CreditResult> {
    assertPoints(input.points);
    return this.transact(async (rows) => {
      const [purchase, account, erased] = await Promise.all([
        rows.purchase(input.id),
        rows.account(input.uid),
        rows.erased(input.uid),
      ]);
      if (purchase) return 'duplicate';
      if (erased) return 'refused';
      rows.putPurchase({ id: input.id, uid: input.uid, points: input.points, at: input.at });
      rows.putAccount(movedAccount(account, input.uid, { available: input.points, held: 0 }, input.at));
      return 'credited';
    });
  }

  // The store returned the money; used points leave a debt.
  async refundPurchase(id: string, at: string): Promise<boolean> {
    return this.transact(async (rows) => {
      const purchase = await rows.purchase(id);
      if (!purchase || purchase.refundedAt) return false;
      const uid = purchase.uid !== null && !(await rows.erased(purchase.uid)) ? purchase.uid : null;
      const account = uid === null ? undefined : await rows.account(uid);
      rows.putPurchase({ ...purchase, uid, refundedAt: at });
      if (uid !== null) rows.putAccount(movedAccount(account, uid, { available: -purchase.points, held: 0 }, at));
      return true;
    });
  }

  // Sets points aside before the work starts; repeating it is free.
  async hold(input: Omit<PointsHold, 'state' | 'settledAt'>): Promise<HoldResult> {
    assertPoints(input.points);
    return this.transact(async (rows) => {
      const [existing, account, erased] = await Promise.all([
        rows.hold(input.id),
        rows.account(input.uid),
        rows.erased(input.uid),
      ]);
      const balance = balanceOf(erased ? undefined : account);
      if (erased) return { ok: false, reason: 'insufficient', balance };
      // Released points were given back, so they may be held again.
      if (existing && (existing.state !== 'released' || existing.uid !== input.uid)) {
        const live = existing.state === 'held' && existing.uid === input.uid;
        return live ? { ok: true, fresh: false, balance } : { ok: false, reason: 'settled', balance };
      }
      if (balance.available < input.points) return { ok: false, reason: 'insufficient', balance };
      const next = movedAccount(account, input.uid, { available: -input.points, held: input.points }, input.at);
      rows.putHold({ ...input, state: 'held' });
      rows.putAccount(next);
      return { ok: true, fresh: true, balance: balanceOf(next) };
    });
  }

  async openHolds(): Promise<PointsHold[]> {
    if (!this.db) return [...this.holds.values()].filter((row) => row.state === 'held');
    const open = await this.db.collection(HOLDS).where('state', '==', 'held').limit(MAX_OPEN_HOLDS).get();
    return open.docs.map((doc) => doc.data() as PointsHold);
  }

  // First answer wins: a spent hold is never given back.
  async settle(id: string, state: 'spent' | 'released', at: string): Promise<boolean> {
    return this.transact(async (rows) => {
      const hold = await rows.hold(id);
      if (!hold || hold.state !== 'held') return false;
      const [account, erased] = await Promise.all([rows.account(hold.uid), rows.erased(hold.uid)]);
      if (erased) return false;
      const returned = state === 'released' ? hold.points : 0;
      rows.putHold({ ...hold, state, settledAt: at });
      rows.putAccount(movedAccount(account, hold.uid, { available: returned, held: -hold.points }, at));
      return true;
    });
  }

  // Runs after the erasure fence, which every writer above reads.

  // Purchases outlive the account without naming it, so none replays.
  async erase(uid: string): Promise<void> {
    if (!this.db) return this.enqueue(async () => this.eraseLocal(uid));
    const db = this.db;
    const [holds, purchases] = await Promise.all([
      db.collection(HOLDS).where('uid', '==', uid).get(),
      db.collection(PURCHASES).where('uid', '==', uid).get(),
    ]);
    await Promise.all([
      db.collection(ACCOUNTS).doc(uid).delete(),
      ...holds.docs.map((doc) => doc.ref.delete()),
      ...purchases.docs.map((doc) => doc.ref.update({ uid: null })),
    ]);
  }

  private transact<T>(action: (rows: Rows) => Promise<T>): Promise<T> {
    if (!this.db) return this.enqueue(() => action(this.localRows()));
    const db = this.db;
    return db.runTransaction(async (tx) => {
      const read = async <R>(name: string, id: string) =>
        (await tx.get(db.collection(name).doc(id))).data() as R | undefined;
      return action({
        account: (uid) => read<PointsAccount>(ACCOUNTS, uid),
        purchase: (id) => read<PointsPurchase>(PURCHASES, id),
        hold: (id) => read<PointsHold>(HOLDS, id),
        erased: (uid) => erasedInTransaction(db, tx, uid),
        putAccount: (row) => void tx.set(db.collection(ACCOUNTS).doc(row.uid), row),
        putPurchase: (row) => void tx.set(db.collection(PURCHASES).doc(row.id), row),
        putHold: (row) => void tx.set(db.collection(HOLDS).doc(row.id), row),
      });
    });
  }

  // One at a time, as the database would serialize them.
  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const run = this.queue.then(action);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private eraseLocal(uid: string): void {
    this.accounts.delete(uid);
    for (const [id, row] of [...this.holds]) if (row.uid === uid) this.holds.delete(id);
    for (const [id, row] of [...this.purchases]) if (row.uid === uid) this.purchases.set(id, { ...row, uid: null });
  }

  private localRows(): Rows {
    return {
      account: async (uid) => this.accounts.get(uid),
      purchase: async (id) => this.purchases.get(id),
      hold: async (id) => this.holds.get(id),
      erased: async (uid) => this.erasedLocally(uid),
      putAccount: (row) => void this.accounts.set(row.uid, row),
      putPurchase: (row) => void this.purchases.set(row.id, row),
      putHold: (row) => void this.holds.set(row.id, row),
    };
  }
}
