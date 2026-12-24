import type { Firestore } from '@google-cloud/firestore';
import type { StepUpAction, StepUpMethod } from '@gamedevpl/contract';
import { timingSafeEqual } from 'node:crypto';
import { PasskeyStore } from './passkeys.js';

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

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
  // Email code: keyed hash, its expiry, wrong tries, and the asking login.
  otpHash?: string;
  otpExpiresAt?: number;
  otpAttempts?: number;
  requester?: string;
}

export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_SENDS_PER_HOUR = 3;
export type EmailCodeResult = { ok: true; challenge: StepUpChallenge } | { ok: false; reason: string };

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
const SENDS = 'stepUpEmailSends';
const HOUR_MS = 60 * 60 * 1000;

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
  private sends = new Map<string, number[]>();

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

  async getChallenge(id: string): Promise<StepUpChallenge | null> {
    if (!this.db) {
      const row = this.challenges.get(id);
      return row ? { ...row } : null;
    }
    const snap = await this.db.collection(CHALLENGES).doc(id).get();
    return snap.exists ? (snap.data() as StepUpChallenge) : null;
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

  // Per-account send budget; false once this hour's sends are spent.
  async recordEmailSend(uid: string, nowMs: number): Promise<boolean> {
    const recent = (sent: number[] = []) => sent.filter((at) => at > nowMs - HOUR_MS);
    if (!this.db) {
      const sent = recent(this.sends.get(uid));
      if (sent.length >= EMAIL_CODE_SENDS_PER_HOUR) return false;
      this.sends.set(uid, [...sent, nowMs]);
      return true;
    }
    const ref = this.db.collection(SENDS).doc(uid);
    return this.db.runTransaction(async (tx) => {
      const sent = recent(((await tx.get(ref)).data() as { sent?: number[] } | undefined)?.sent);
      if (sent.length >= EMAIL_CODE_SENDS_PER_HOUR) return false;
      tx.set(ref, { sent: [...sent, nowMs], expiresAt: nowMs + HOUR_MS });
      return true;
    });
  }

  // New code replaces the old; challenge lives as long as it.
  async setEmailCode(
    id: string,
    binding: { uid: string; requester: string },
    otpHash: string,
    otpExpiresAt: number,
    nowMs: number,
  ): Promise<boolean> {
    const open = (row: StepUpChallenge | undefined): row is StepUpChallenge =>
      row !== undefined &&
      row.uid === binding.uid &&
      row.usedAt === undefined &&
      row.expiresAt > nowMs &&
      (row.otpAttempts ?? 0) < EMAIL_CODE_MAX_ATTEMPTS;
    const patch = (row: StepUpChallenge) => ({
      otpHash,
      otpExpiresAt,
      requester: binding.requester,
      expiresAt: Math.max(row.expiresAt, otpExpiresAt),
    });
    if (!this.db) {
      const row = this.challenges.get(id);
      if (!open(row)) return false;
      this.challenges.set(id, { ...row, ...patch(row) });
      return true;
    }
    const ref = this.db.collection(CHALLENGES).doc(id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const row = snap.exists ? (snap.data() as StepUpChallenge) : undefined;
      if (!open(row)) return false;
      tx.update(ref, patch(row));
      return true;
    });
  }

  // Right code burns the challenge; the fifth wrong one kills it.
  async tryEmailCode(
    id: string,
    binding: { uid: string; requester: string },
    otpHash: string,
    nowMs: number,
  ): Promise<EmailCodeResult> {
    const judge = (row: StepUpChallenge | undefined): { result: EmailCodeResult; patch?: Partial<StepUpChallenge> } => {
      if (!row || row.uid !== binding.uid || row.usedAt !== undefined || row.expiresAt <= nowMs) {
        return { result: { ok: false, reason: 'challenge_invalid' } };
      }
      if (!row.otpHash || row.requester !== binding.requester) return { result: { ok: false, reason: 'no_code' } };
      if ((row.otpExpiresAt ?? 0) <= nowMs) return { result: { ok: false, reason: 'code_expired' } };
      if (sameHash(row.otpHash, otpHash)) return { result: { ok: true, challenge: row }, patch: { usedAt: nowMs } };
      const attempts = (row.otpAttempts ?? 0) + 1;
      const dead = attempts >= EMAIL_CODE_MAX_ATTEMPTS;
      return {
        result: { ok: false, reason: dead ? 'too_many_attempts' : 'wrong_code' },
        patch: dead ? { otpAttempts: attempts, usedAt: nowMs } : { otpAttempts: attempts },
      };
    };
    if (!this.db) {
      const row = this.challenges.get(id);
      const { result, patch } = judge(row);
      if (row && patch) this.challenges.set(id, { ...row, ...patch });
      return result;
    }
    const ref = this.db.collection(CHALLENGES).doc(id);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const { result, patch } = judge(snap.exists ? (snap.data() as StepUpChallenge) : undefined);
      if (patch) tx.update(ref, patch);
      return result;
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
      this.sends.delete(uid);
      return;
    }
    const db = this.db;
    const [challenges, grants] = await Promise.all([
      db.collection(CHALLENGES).where('uid', '==', uid).get(),
      db.collection(GRANTS).where('uid', '==', uid).get(),
    ]);
    await Promise.all([...challenges.docs, ...grants.docs].map((doc) => doc.ref.delete()));
    await db.collection(SENDS).doc(uid).delete();
  }
}
