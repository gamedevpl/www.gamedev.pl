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

  // False when the credential id is already registered.
  async add(record: PasskeyRecord): Promise<boolean> {
    if (!this.db) {
      if (this.rows.has(record.id)) return false;
      this.rows.set(record.id, { ...record });
      return true;
    }
    try {
      await this.db
        .collection(PASSKEYS)
        .doc(record.id)
        .create({ ...record });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === 6) return false;
      throw error;
    }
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
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || (snap.data() as PasskeyRecord).uid !== uid) return false;
      tx.delete(ref);
      return true;
    });
  }

  async erase(uid: string): Promise<void> {
    for (const row of await this.list(uid)) await this.remove(uid, row.id);
  }
}
