import { dreamClaimHolds, ownsDreamClaim, finishClaim, type DreamClaimRef } from './dream-claim.js';
export { dreamClaimHolds, ownsDreamClaim, DREAM_CLAIM_TTL_MS, type DreamClaimRef } from './dream-claim.js';
import { assertAgentRound, writeAgentRoundDocuments } from './agent-round-write.js';
import { FieldValue } from '@google-cloud/firestore';
import type { GuardedFirestore } from '../shelf-guard-firestore.js';
import type { SubmissionRecord } from '../records/submission.js';

export type GateHoldMode = NonNullable<SubmissionRecord['gateHold']>['mode'];

// Which of the three refused, so a caller never guesses between them.
export type DreamClaimRefusedBy = 'round' | 'claim' | 'version';

export type DreamClaimResult = { claimed: true } | { claimed: false; refusedBy: DreamClaimRefusedBy };

export function gateRepairEligible(
  record: SubmissionRecord | undefined,
  version: string,
  roundGeneration: number,
): boolean {
  return Boolean(
    record &&
    record.builder !== 'self' &&
    !record.builderHandoff &&
    record.state === 'needs_changes' &&
    (record.roundGeneration ?? 1) === roundGeneration &&
    (record.previewVersion ?? record.deliveredVersion) === version &&
    record.gateRepair?.roundGeneration !== roundGeneration,
  );
}

// A new round counts from zero; null once `max` are spent.
function nextVisualTargetAttempts(
  sub: Pick<SubmissionRecord, 'visualTargetAttempts'>,
  generation: number,
  max: number,
): { generation: number; count: number } | null {
  const held = sub.visualTargetAttempts?.generation === generation ? sub.visualTargetAttempts.count : 0;
  return held < max ? { generation, count: held + 1 } : null;
}

export interface RoundBudgetStore {
  // Increments and returns how many seed regenerations this job has asked for.
  incrementSeedRegenerations(jobId: number, generation?: number): Promise<number>;

  // Increments the per-round and whole-job sources-delivery counts.
  incrementRoundDeliveryCount(jobId: number, generation?: number): Promise<number>;

  // Bumps the typecheck-preflight refusal count for this round.
  incrementRoundTypecheckPreflightRefusals(jobId: number, generation?: number): Promise<number>;

  // Stores or clears bypass diagnostics after the refusal cap.
  setRoundTypecheckPreflightBypassErrors(jobId: number, message: string | null, generation?: number): Promise<void>;

  // Remembers (or forgets) staged files refused for gate capacity.
  setGateHold(jobId: number, at: string | null, generation?: number, mode?: GateHoldMode): Promise<void>;

  // Bumps submit attempts -- every deliver call that reaches preflight.
  incrementRoundSubmitAttempts(jobId: number, generation?: number): Promise<number>;

  // Reserves one of `max` visual_target attempts for this round, atomically.
  reserveVisualTarget(jobId: number, generation: number, max: number): Promise<number | null>;
  // Hands back one reserved attempt that bought nothing.
  releaseVisualTarget(jobId: number, generation: number): Promise<void>;

  // Bumps the audio or symbols preflight refusal count.
  incrementRoundPreflightRefusal(jobId: number, kind: 'audio' | 'symbols', generation?: number): Promise<number>;

  // Records that a gate metric was logged for this version/status key.
  setRoundLastGateMetricKey(jobId: number, key: string): Promise<void>;

  claimGateRepair(jobId: number, version: string, at: string, roundGeneration: number): Promise<boolean>;

  // First caller per version and round wins; a stale caller takes nothing.
  claimDreamRun(jobId: number, version: string, at: string, roundGeneration: number): Promise<DreamClaimResult>;

  // Marks a run finished, posted or not; the TTL is for silence.
  finishDreamRun(jobId: number, claim: DreamClaimRef, at: string): Promise<void>;
}

export class InMemoryRoundBudgetStore implements RoundBudgetStore {
  constructor(private submissions: Map<number, SubmissionRecord>) {}

  async incrementSeedRegenerations(jobId: number, generation?: number): Promise<number> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return 0;
    const seedRegenerations = (sub.seedRegenerations ?? 0) + 1;
    this.submissions.set(jobId, { ...sub, seedRegenerations });
    return seedRegenerations;
  }

  async incrementRoundDeliveryCount(jobId: number, generation?: number): Promise<number> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return 0;
    const roundDeliveryCount = (sub.roundDeliveryCount ?? 0) + 1;
    const jobDeliveryCount = (sub.jobDeliveryCount ?? 0) + 1;
    this.submissions.set(jobId, { ...sub, roundDeliveryCount, jobDeliveryCount });
    return roundDeliveryCount;
  }

  async incrementRoundTypecheckPreflightRefusals(jobId: number, generation?: number): Promise<number> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return 0;
    const roundTypecheckPreflightRefusals = (sub.roundTypecheckPreflightRefusals ?? 0) + 1;
    this.submissions.set(jobId, { ...sub, roundTypecheckPreflightRefusals });
    return roundTypecheckPreflightRefusals;
  }

  async setRoundTypecheckPreflightBypassErrors(
    jobId: number,
    message: string | null,
    generation?: number,
  ): Promise<void> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return;
    if (message == null) {
      const next = { ...sub };
      delete next.roundTypecheckPreflightBypassErrors;
      this.submissions.set(jobId, next);
      return;
    }
    this.submissions.set(jobId, { ...sub, roundTypecheckPreflightBypassErrors: message });
  }

  async setGateHold(jobId: number, at: string | null, generation?: number, mode?: GateHoldMode): Promise<void> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return;
    const next = { ...sub };
    if (at === null) delete next.gateHold;
    else next.gateHold = { at, roundGeneration: generation ?? sub.roundGeneration ?? 1, mode: mode ?? 'preview' };
    this.submissions.set(jobId, next);
  }

  async reserveVisualTarget(jobId: number, generation: number, max: number): Promise<number | null> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    const next = sub ? nextVisualTargetAttempts(sub, generation, max) : null;
    if (!sub || !next) return null;
    this.submissions.set(jobId, { ...sub, visualTargetAttempts: next });
    return next.count;
  }

  async releaseVisualTarget(jobId: number, generation: number): Promise<void> {
    const sub = this.submissions.get(jobId);
    const held = sub?.visualTargetAttempts;
    if (!sub || held?.generation !== generation || held.count < 1) return;
    this.submissions.set(jobId, { ...sub, visualTargetAttempts: { generation, count: held.count - 1 } });
  }

  async incrementRoundSubmitAttempts(jobId: number, generation?: number): Promise<number> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return 0;
    const roundSubmitAttempts = (sub.roundSubmitAttempts ?? 0) + 1;
    this.submissions.set(jobId, { ...sub, roundSubmitAttempts });
    return roundSubmitAttempts;
  }

  async incrementRoundPreflightRefusal(jobId: number, kind: 'audio' | 'symbols', generation?: number): Promise<number> {
    const sub = this.submissions.get(jobId);
    assertAgentRound(sub, generation);
    if (!sub) return 0;
    if (kind === 'audio') {
      const roundPreflightRefusalsAudio = (sub.roundPreflightRefusalsAudio ?? 0) + 1;
      this.submissions.set(jobId, { ...sub, roundPreflightRefusalsAudio });
      return roundPreflightRefusalsAudio;
    }
    const roundPreflightRefusalsSymbols = (sub.roundPreflightRefusalsSymbols ?? 0) + 1;
    this.submissions.set(jobId, { ...sub, roundPreflightRefusalsSymbols });
    return roundPreflightRefusalsSymbols;
  }

  async setRoundLastGateMetricKey(jobId: number, key: string): Promise<void> {
    const sub = this.submissions.get(jobId);
    if (!sub) return;
    this.submissions.set(jobId, { ...sub, roundLastGateMetricKey: key });
  }

  async claimGateRepair(jobId: number, version: string, at: string, roundGeneration: number): Promise<boolean> {
    const sub = this.submissions.get(jobId);
    if (!gateRepairEligible(sub, version, roundGeneration)) return false;
    this.submissions.set(jobId, { ...sub!, gateRepair: { version, roundGeneration, claimedAt: at } });
    return true;
  }

  async claimDreamRun(jobId: number, version: string, at: string, roundGeneration: number): Promise<DreamClaimResult> {
    const sub = this.submissions.get(jobId);
    if (!sub || (sub.roundGeneration ?? 1) !== roundGeneration) return { claimed: false, refusedBy: 'round' };
    // A moved delivery outranks a held claim; both can hold.
    if ((sub.previewVersion ?? sub.deliveredVersion) !== version) return { claimed: false, refusedBy: 'version' };
    if (dreamClaimHolds(sub.dreamRun, version, at, roundGeneration)) return { claimed: false, refusedBy: 'claim' };
    this.submissions.set(jobId, { ...sub, dreamRun: { version, claimedAt: at, roundGeneration } });
    return { claimed: true };
  }

  async finishDreamRun(jobId: number, claim: DreamClaimRef, at: string): Promise<void> {
    const sub = this.submissions.get(jobId);
    // An expired worker must not close the attempt that replaced it.
    if (!sub || !ownsDreamClaim(sub.dreamRun, claim)) return;
    this.submissions.set(jobId, { ...sub, dreamRun: finishClaim(sub.dreamRun!, claim, at) });
  }
}

export class FirestoreRoundBudgetStore implements RoundBudgetStore {
  constructor(private db: GuardedFirestore) {}

  private ref(jobId: number) {
    return this.db.collection('submissions').doc(String(jobId));
  }

  async incrementSeedRegenerations(jobId: number, generation?: number): Promise<number> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      assertAgentRound(snap.exists ? (snap.data() as SubmissionRecord) : undefined, generation);
      if (!snap.exists) return 0;
      const current = snap.data() as SubmissionRecord;
      const seedRegenerations = (current.seedRegenerations ?? 0) + 1;
      tx.set(ref, { seedRegenerations }, { merge: true });
      return seedRegenerations;
    });
  }

  async incrementRoundDeliveryCount(jobId: number, generation?: number): Promise<number> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      assertAgentRound(snap.exists ? (snap.data() as SubmissionRecord) : undefined, generation);
      if (!snap.exists) return 0;
      const current = snap.data() as SubmissionRecord;
      const roundDeliveryCount = (current.roundDeliveryCount ?? 0) + 1;
      const jobDeliveryCount = (current.jobDeliveryCount ?? 0) + 1;
      tx.set(ref, { roundDeliveryCount, jobDeliveryCount }, { merge: true });
      return roundDeliveryCount;
    });
  }

  async incrementRoundTypecheckPreflightRefusals(jobId: number, generation?: number): Promise<number> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      assertAgentRound(snap.exists ? (snap.data() as SubmissionRecord) : undefined, generation);
      if (!snap.exists) return 0;
      const current = snap.data() as SubmissionRecord;
      const roundTypecheckPreflightRefusals = (current.roundTypecheckPreflightRefusals ?? 0) + 1;
      tx.set(ref, { roundTypecheckPreflightRefusals }, { merge: true });
      return roundTypecheckPreflightRefusals;
    });
  }

  async setRoundTypecheckPreflightBypassErrors(
    jobId: number,
    message: string | null,
    generation?: number,
  ): Promise<void> {
    const ref = this.ref(jobId);
    if (message == null) {
      await writeAgentRoundDocuments(this.db, jobId, generation, [
        { ref, data: { roundTypecheckPreflightBypassErrors: FieldValue.delete() }, merge: true },
      ]);
      return;
    }
    await writeAgentRoundDocuments(this.db, jobId, generation, [
      { ref, data: { roundTypecheckPreflightBypassErrors: message }, merge: true },
    ]);
  }

  async setGateHold(jobId: number, at: string | null, generation?: number, mode?: GateHoldMode): Promise<void> {
    const gateHold =
      at === null ? FieldValue.delete() : { at, roundGeneration: generation ?? 1, mode: mode ?? 'preview' };
    await writeAgentRoundDocuments(this.db, jobId, generation, [
      { ref: this.ref(jobId), data: { gateHold }, merge: true },
    ]);
  }

  async reserveVisualTarget(jobId: number, generation: number, max: number): Promise<number | null> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const sub = snap.exists ? (snap.data() as SubmissionRecord) : undefined;
      assertAgentRound(sub, generation);
      const next = sub ? nextVisualTargetAttempts(sub, generation, max) : null;
      if (!next) return null;
      tx.set(ref, { visualTargetAttempts: next }, { merge: true });
      return next.count;
    });
  }

  async releaseVisualTarget(jobId: number, generation: number): Promise<void> {
    const ref = this.ref(jobId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const held = snap.exists ? (snap.data() as SubmissionRecord).visualTargetAttempts : undefined;
      if (held?.generation !== generation || held.count < 1) return;
      tx.set(ref, { visualTargetAttempts: { generation, count: held.count - 1 } }, { merge: true });
    });
  }

  async incrementRoundSubmitAttempts(jobId: number, generation?: number): Promise<number> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      assertAgentRound(snap.exists ? (snap.data() as SubmissionRecord) : undefined, generation);
      if (!snap.exists) return 0;
      const current = snap.data() as SubmissionRecord;
      const roundSubmitAttempts = (current.roundSubmitAttempts ?? 0) + 1;
      tx.set(ref, { roundSubmitAttempts }, { merge: true });
      return roundSubmitAttempts;
    });
  }

  async incrementRoundPreflightRefusal(jobId: number, kind: 'audio' | 'symbols', generation?: number): Promise<number> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      assertAgentRound(snap.exists ? (snap.data() as SubmissionRecord) : undefined, generation);
      if (!snap.exists) return 0;
      const current = snap.data() as SubmissionRecord;
      if (kind === 'audio') {
        const roundPreflightRefusalsAudio = (current.roundPreflightRefusalsAudio ?? 0) + 1;
        tx.set(ref, { roundPreflightRefusalsAudio }, { merge: true });
        return roundPreflightRefusalsAudio;
      }
      const roundPreflightRefusalsSymbols = (current.roundPreflightRefusalsSymbols ?? 0) + 1;
      tx.set(ref, { roundPreflightRefusalsSymbols }, { merge: true });
      return roundPreflightRefusalsSymbols;
    });
  }

  async setRoundLastGateMetricKey(jobId: number, key: string): Promise<void> {
    await this.ref(jobId).set({ roundLastGateMetricKey: key }, { merge: true });
  }

  async claimGateRepair(jobId: number, version: string, at: string, roundGeneration: number): Promise<boolean> {
    const ref = this.ref(jobId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || !gateRepairEligible(snap.data() as SubmissionRecord, version, roundGeneration)) return false;
      tx.set(ref, { gateRepair: { version, roundGeneration, claimedAt: at } }, { merge: true });
      return true;
    });
  }

  async claimDreamRun(jobId: number, version: string, at: string, roundGeneration: number): Promise<DreamClaimResult> {
    const ref = this.ref(jobId);
    return this.db.runTransaction<DreamClaimResult>(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { claimed: false, refusedBy: 'round' };
      const current = snap.data() as SubmissionRecord;
      // A caller whose round moved takes nothing on its way out.
      if ((current.roundGeneration ?? 1) !== roundGeneration) return { claimed: false, refusedBy: 'round' };
      // A moved delivery outranks a held claim; both can hold.
      if ((current.previewVersion ?? current.deliveredVersion) !== version) {
        return { claimed: false, refusedBy: 'version' };
      }
      if (dreamClaimHolds(current.dreamRun, version, at, roundGeneration))
        return { claimed: false, refusedBy: 'claim' };
      // A merged map keeps what it omits; start clean.
      tx.set(
        ref,
        {
          dreamRun: {
            version,
            claimedAt: at,
            roundGeneration,
            postedAt: FieldValue.delete(),
            endedAt: FieldValue.delete(),
            superseded: FieldValue.delete(),
          },
        },
        { merge: true },
      );
      return { claimed: true };
    });
  }

  async finishDreamRun(jobId: number, claim: DreamClaimRef, at: string): Promise<void> {
    const ref = this.ref(jobId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const held = (snap.data() as SubmissionRecord | undefined)?.dreamRun;
      // An expired worker must not close the attempt that replaced it.
      if (!ownsDreamClaim(held, claim)) return;
      tx.set(ref, { dreamRun: finishClaim(held!, claim, at) }, { merge: true });
    });
  }
}
