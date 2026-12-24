import type { Firestore } from '@google-cloud/firestore';
import type { StepUpAction, StepUpMethod } from '@gamedevpl/contract';
import { PasskeyStore } from './passkeys.js';

// A single-use challenge, keyed by its random id.
export interface StepUpChallenge {
  id: string;
  uid: string;
  action: StepUpAction;
  resource: string;
  providerNonce: string;
  // WebAuthn challenge, base64url; absent when no passkey was offered.
  webauthnChallenge?: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}

// Single-use grant, keyed by the client token's hash.
export interface StepUpGrant {
  hash: string;
  uid: string;
  action: StepUpAction;
  resource: string;
  method: StepUpMethod;
  authAt: number;
  expiresAt: number;
  usedAt?: number;
}

export interface StepUpBinding {
  uid: string;
  action: StepUpAction;
  resource: string;
}

const CHALLENGES = 'stepUpChallenges';
const GRANTS = 'stepUpGrants';

function grantMatches(row: StepUpGrant | undefined, binding: StepUpBinding, nowMs: number): row is StepUpGrant {
  return (
    row !== undefined &&
    row.usedAt === undefined &&
    row.expiresAt > nowMs &&
    row.uid === binding.uid &&
    row.action === binding.action &&
    row.resource === binding.resource
  );
}

export class StepUpStore {
  // Used without a database, by tests and local development.
  private challenges = new Map<string, StepUpChallenge>();
  private grants = new Map<string, StepUpGrant>();

  readonly passkeys: PasskeyStore;

  constructor(private db: Firestore | null = null) {
    this.passkeys = new PasskeyStore(db);
  }

  async createChallenge(challenge: StepUpChallenge): Promise<void> {
    if (!this.db) {
      this.challenges.set(challenge.id, { ...challenge });
      return;
    }
    await this.db
      .collection(CHALLENGES)
      .doc(challenge.id)
      .create({ ...challenge });
  }

  // Burned on first read, so a failed proof cannot retry it.
  async consumeChallenge(id: string, uid: string, nowMs: number): Promise<StepUpChallenge | null> {
    const usable = (row: StepUpChallenge) => row.usedAt === undefined && row.uid === uid && row.expiresAt > nowMs;
    if (!this.db) {
      const row = this.challenges.get(id);
      if (!row || row.usedAt !== undefined) return null;
      this.challenges.set(id, { ...row, usedAt: nowMs });
      return usable(row) ? { ...row } : null;
    }
    const db = this.db;
    const ref = db.collection(CHALLENGES).doc(id);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const row = snap.data() as StepUpChallenge;
      if (row.usedAt !== undefined || row.uid !== uid) return null;
      tx.update(ref, { usedAt: nowMs });
      return usable(row) ? row : null;
    });
  }

  async createGrant(grant: StepUpGrant): Promise<void> {
    if (!this.db) {
      this.grants.set(grant.hash, { ...grant });
      return;
    }
    await this.db
      .collection(GRANTS)
      .doc(grant.hash)
      .create({ ...grant });
  }

  // Read-only check; the action itself must still consume the grant.
  async peekGrant(hash: string, binding: StepUpBinding, nowMs: number): Promise<boolean> {
    if (!this.db) return grantMatches(this.grants.get(hash), binding, nowMs);
    const snap = await this.db.collection(GRANTS).doc(hash).get();
    return grantMatches(snap.exists ? (snap.data() as StepUpGrant) : undefined, binding, nowMs);
  }

  // Transactional, so two requests racing one grant cannot both pass.
  async consumeGrant(hash: string, binding: StepUpBinding, nowMs: number): Promise<StepUpGrant | null> {
    if (!this.db) {
      const row = this.grants.get(hash);
      if (!grantMatches(row, binding, nowMs)) return null;
      this.grants.set(hash, { ...row, usedAt: nowMs });
      return { ...row };
    }
    const db = this.db;
    const ref = db.collection(GRANTS).doc(hash);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const row = snap.exists ? (snap.data() as StepUpGrant) : undefined;
      if (!grantMatches(row, binding, nowMs)) return null;
      tx.update(ref, { usedAt: nowMs });
      return row;
    });
  }

  // Account erasure: drop every outstanding challenge and grant.
  async erase(uid: string): Promise<void> {
    await this.passkeys.erase(uid);
    if (!this.db) {
      for (const [id, row] of [...this.challenges]) if (row.uid === uid) this.challenges.delete(id);
      for (const [hash, row] of [...this.grants]) if (row.uid === uid) this.grants.delete(hash);
      return;
    }
    const db = this.db;
    const [challenges, grants] = await Promise.all([
      db.collection(CHALLENGES).where('uid', '==', uid).get(),
      db.collection(GRANTS).where('uid', '==', uid).get(),
    ]);
    await Promise.all([...challenges.docs, ...grants.docs].map((doc) => doc.ref.delete()));
  }
}
