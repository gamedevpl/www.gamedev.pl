import type { Firestore } from '@google-cloud/firestore';

// Single-use play codes by hash; used rows still count for limits.
export interface DraftPlayCode {
  hash: string;
  uid: string;
  jobId: number;
  slug: string;
  version: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}

export interface DraftPlayMintLimit {
  nowMs: number;
  windowMs: number;
  max: number;
}

const COLLECTION = 'draftPlayCodes';

// Rows past both their expiry and the rate window carry no information.
function stale(code: DraftPlayCode, limit: DraftPlayMintLimit): boolean {
  return code.expiresAt <= limit.nowMs && code.createdAt <= limit.nowMs - limit.windowMs;
}

export class DraftPlayCodes {
  // Used without a database, by tests and local development.
  private local = new Map<string, DraftPlayCode>();

  constructor(private db: Firestore | null = null) {}

  // Stores the code unless its owner minted `max` codes inside the window.
  async mint(code: DraftPlayCode, limit: DraftPlayMintLimit): Promise<boolean> {
    const recent = (rows: DraftPlayCode[]) => rows.filter((row) => row.createdAt > limit.nowMs - limit.windowMs).length;
    if (!this.db) {
      const mine = [...this.local.values()].filter((row) => row.uid === code.uid);
      for (const row of mine) if (stale(row, limit)) this.local.delete(row.hash);
      if (recent(mine) >= limit.max) return false;
      this.local.set(code.hash, { ...code });
      return true;
    }
    const db = this.db;
    const collection = db.collection(COLLECTION);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(collection.where('uid', '==', code.uid));
      const mine = snap.docs.map((doc) => doc.data() as DraftPlayCode);
      if (recent(mine) >= limit.max) return false;
      for (const row of mine) if (stale(row, limit)) tx.delete(collection.doc(row.hash));
      tx.create(collection.doc(code.hash), { ...code });
      return true;
    });
  }

  // Marks the row used; only a fresh, unused row is returned.
  async consume(hash: string, nowMs: number): Promise<DraftPlayCode | null> {
    const usable = (row: DraftPlayCode) => row.usedAt === undefined && row.expiresAt > nowMs;
    if (!this.db) {
      const row = this.local.get(hash);
      if (!row || row.usedAt !== undefined) return null;
      this.local.set(hash, { ...row, usedAt: nowMs });
      return usable(row) ? { ...row } : null;
    }
    const db = this.db;
    const ref = db.collection(COLLECTION).doc(hash);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const row = snap.data() as DraftPlayCode;
      if (row.usedAt !== undefined) return null;
      tx.update(ref, { usedAt: nowMs });
      return usable(row) ? row : null;
    });
  }

  // Account erasure: drop every outstanding code the person minted.
  async erase(uid: string): Promise<void> {
    if (!this.db) {
      for (const row of [...this.local.values()]) if (row.uid === uid) this.local.delete(row.hash);
      return;
    }
    const snap = await this.db.collection(COLLECTION).where('uid', '==', uid).get();
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
  }
}
