import type { Firestore } from '@google-cloud/firestore';

// One WebAuthn credential, keyed by its credential id (base64url).
export interface PasskeyRecord {
  id: string;
  uid: string;
  publicKey: string;
  counter: number;
  transports: string[];
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

const PASSKEYS = 'passkeys';
// Per-account count, so the cap holds under concurrent registrations.
const OWNERS = 'passkeyOwners';
export const MAX_PASSKEYS_PER_ACCOUNT = 10;

export class PasskeyStore {
  // Used without a database, by tests and local development.
  private rows = new Map<string, PasskeyRecord>();

  constructor(private db: Firestore | null = null) {}

  async list(uid: string): Promise<PasskeyRecord[]> {
    if (!this.db) return [...this.rows.values()].filter((row) => row.uid === uid).map((row) => ({ ...row }));
    const snap = await this.db.collection(PASSKEYS).where('uid', '==', uid).limit(MAX_PASSKEYS_PER_ACCOUNT).get();
    return snap.docs.map((doc) => doc.data() as PasskeyRecord);
  }

  async get(id: string): Promise<PasskeyRecord | null> {
    if (!this.db) {
      const row = this.rows.get(id);
      return row ? { ...row } : null;
    }
    const snap = await this.db.collection(PASSKEYS).doc(id).get();
    return snap.exists ? (snap.data() as PasskeyRecord) : null;
  }

  // Refuses a known credential id, or an account already at the cap.
  async add(record: PasskeyRecord): Promise<'added' | 'exists' | 'full'> {
    if (!this.db) {
      if (this.rows.has(record.id)) return 'exists';
      if ((await this.list(record.uid)).length >= MAX_PASSKEYS_PER_ACCOUNT) return 'full';
      this.rows.set(record.id, { ...record });
      return 'added';
    }
    const db = this.db;
    const ref = db.collection(PASSKEYS).doc(record.id);
    const owner = db.collection(OWNERS).doc(record.uid);
    return db.runTransaction(async (tx) => {
      const [existing, counted] = await Promise.all([tx.get(ref), tx.get(owner)]);
      if (existing.exists) return 'exists';
      const count = (counted.data()?.count as number | undefined) ?? 0;
      if (count >= MAX_PASSKEYS_PER_ACCOUNT) return 'full';
      tx.create(ref, { ...record });
      tx.set(owner, { count: count + 1 });
      return 'added';
    });
  }

  async markUsed(id: string, counter: number, at: string): Promise<void> {
    if (!this.db) {
      const row = this.rows.get(id);
      if (row) this.rows.set(id, { ...row, counter, lastUsedAt: at });
      return;
    }
    await this.db.collection(PASSKEYS).doc(id).update({ counter, lastUsedAt: at });
  }

  // False when the passkey is missing or belongs to someone else.
  async remove(uid: string, id: string): Promise<boolean> {
    if (!this.db) {
      if (this.rows.get(id)?.uid !== uid) return false;
      this.rows.delete(id);
      return true;
    }
    const ref = this.db.collection(PASSKEYS).doc(id);
    const owner = this.db.collection(OWNERS).doc(uid);
    return this.db.runTransaction(async (tx) => {
      const [snap, counted] = await Promise.all([tx.get(ref), tx.get(owner)]);
      if (!snap.exists || (snap.data() as PasskeyRecord).uid !== uid) return false;
      tx.delete(ref);
      tx.set(owner, { count: Math.max(0, ((counted.data()?.count as number | undefined) ?? 1) - 1) });
      return true;
    });
  }

  // Every record of the account, not only the first page of it.
  async erase(uid: string): Promise<void> {
    if (!this.db) {
      for (const row of await this.list(uid)) this.rows.delete(row.id);
      return;
    }
    for (;;) {
      const page = await this.db.collection(PASSKEYS).where('uid', '==', uid).limit(MAX_PASSKEYS_PER_ACCOUNT).get();
      if (page.empty) break;
      const batch = this.db.batch();
      for (const doc of page.docs) batch.delete(doc.ref);
      await batch.commit();
    }
    await this.db.collection(OWNERS).doc(uid).delete();
  }
}
