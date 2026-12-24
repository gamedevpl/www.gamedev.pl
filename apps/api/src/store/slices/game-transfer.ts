import { FieldValue } from '@google-cloud/firestore';
import type { GuardedFirestore } from '../shelf-guard-firestore.js';
import { transferredAccess, type GameAccessRecord } from '../records/game-access.js';
import {
  effectiveStatus,
  isOpen,
  isPending,
  newTransferInvitation,
  settleDue,
  settlingInvitation,
  type GameTransferInvitation,
} from '../records/game-transfer.js';
import { erasedIncarnation } from '../records/game-access.js';
import { isActiveBuildRound, revokedRoundGeneration } from '../../creation/job-state.js';
import type { JobState } from '@gamedevpl/contract';
import type { JobTransition } from '../../creation/job-state.js';
import { answersInvitation, fenceAt, newestRounds, ownerMatches, recipientEligible } from './game-transfer-rules.js';
export { MAX_REVOKED_ROUNDS_PER_TRANSFER } from './game-transfer-rules.js';
export { InMemoryGameTransferStore } from './game-transfer-memory.js';

export interface GameTransferStore {
  // Status is materialized against `at`; a stale pending row reads as expired.
  getActiveGameTransfer(slug: string, at: string): Promise<GameTransferInvitation | null>;

  // 'busy'/'ineligible'/'stale_owner': pending, an erased party, a stale owner.
  createGameTransferInvitation(
    slug: string,
    senderUid: string,
    recipientUid: string,
    accessRevision: number,
    at: string,
    recipientCode?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner'>;

  // Pending → settling: the sender may still cancel until effectiveAt.
  beginGameTransferSettlement(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
    settleMs?: number,
  ): Promise<GameTransferInvitation | 'ineligible' | 'stale_owner' | null>;

  // Moves ownership: a pending row now, a settling one once due.
  acceptGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner' | null>;

  // Null when not pending or settling, not the sender, or another offer.
  cancelGameTransferInvitation(
    slug: string,
    senderUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null>;

  // Null when not pending, not the recipient, or another offer.
  rejectGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null>;

  // Every invitation still pending or settling for uid as recipient.
  listPendingGameTransfersForRecipient(uid: string, at: string): Promise<GameTransferInvitation[]>;
}

export class FirestoreGameTransferStore implements GameTransferStore {
  constructor(private db: GuardedFirestore) {}

  private doc(slug: string) {
    return this.db.collection('gameTransfers').doc(slug);
  }

  // Same fence collection gameAccessStore writes on erasure.
  private erasureFence(uid: string) {
    return this.db.collection('erasedAccounts').doc(uid);
  }

  async getActiveGameTransfer(slug: string, at: string): Promise<GameTransferInvitation | null> {
    const snap = await this.doc(slug).get();
    if (!snap.exists) return null;
    const record = snap.data() as GameTransferInvitation;
    return { ...record, status: effectiveStatus(record, at) };
  }

  async createGameTransferInvitation(
    slug: string,
    senderUid: string,
    recipientUid: string,
    accessRevision: number,
    at: string,
    recipientCode?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner'> {
    const ref = this.doc(slug);
    const accessRef = this.db.collection('gameAccess').doc(slug);
    const recipientRef = this.db.collection('users').doc(recipientUid);
    const codeRef = recipientCode !== undefined ? this.db.collection('recipientCodes').doc(recipientCode) : null;
    return this.db.runTransaction(async (tx) => {
      const [snap, senderFence, recipientFence, accessSnap, senderSnap, recipientSnap, codeSnap] = await Promise.all([
        tx.get(ref),
        tx.get(this.erasureFence(senderUid)),
        tx.get(this.erasureFence(recipientUid)),
        tx.get(accessRef),
        tx.get(this.db.collection('users').doc(senderUid)),
        tx.get(recipientRef),
        codeRef ? tx.get(codeRef) : Promise.resolve(null),
      ]);

      const game = (await tx.get(this.db.collection('games').doc(slug))).data();
      if (game?.trash || game?.purged) return 'stale_owner';
      // Re-read at commit time, not the route's earlier code lookup.
      const sender = senderSnap.exists ? (senderSnap.data() as { createdAt?: string }) : null;
      const recipient = recipientSnap.exists
        ? (recipientSnap.data() as { tier: string; deletionScheduledFor?: string; createdAt?: string })
        : null;
      if (erasedIncarnation(sender, fenceAt(senderFence))) return 'ineligible';
      if (erasedIncarnation(recipient, fenceAt(recipientFence))) return 'ineligible';
      if (!recipientEligible(recipient)) return 'ineligible';

      // A rotation between lookup and commit revokes the code.
      if (codeSnap && (!codeSnap.exists || (codeSnap.data() as { uid: string }).uid !== recipientUid)) {
        return 'ineligible';
      }

      const access = accessSnap.exists ? (accessSnap.data() as GameAccessRecord) : null;
      if (!access || !ownerMatches(access, senderUid, accessRevision)) return 'stale_owner';

      // A pending row from a superseded owner does not block this one.
      const existing = snap.exists ? (snap.data() as GameTransferInvitation) : null;
      const existingCurrent = existing !== null && ownerMatches(access, existing.senderUid, existing.accessRevision);
      if (existingCurrent && isOpen(existing, at)) return 'busy';

      const invite = newTransferInvitation(slug, senderUid, recipientUid, accessRevision, at);
      tx.set(ref, invite);
      return invite;
    });
  }

  async acceptGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner' | null> {
    const ref = this.doc(slug);
    const accessRef = this.db.collection('gameAccess').doc(slug);
    const gameRef = this.db.collection('games').doc(slug);
    const agentKeyRef = this.db.collection('gameAgentKeys').doc(slug);
    const activeQuery = this.db.collection('submissions').where('slug', '==', slug);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? (snap.data() as GameTransferInvitation) : null;
      if (!existing || existing.recipientUid !== recipientUid) return null;
      if (!answersInvitation(existing, invitationId)) return null;
      if (existing.status === 'accepted') return existing;
      if (existing.status === 'settling' && !settleDue(existing, at)) return existing;
      if (existing.status !== 'settling' && !isPending(existing, at)) return null;

      const [senderFence, recipientFence, senderSnap, recipientSnap, accessSnap, activeSnap, gameSnap, agentKeySnap] =
        await Promise.all([
          tx.get(this.erasureFence(existing.senderUid)),
          tx.get(this.erasureFence(recipientUid)),
          tx.get(this.db.collection('users').doc(existing.senderUid)),
          tx.get(this.db.collection('users').doc(recipientUid)),
          tx.get(accessRef),
          tx.get(activeQuery),
          tx.get(gameRef),
          tx.get(agentKeyRef),
        ]);

      const sender = senderSnap.exists ? (senderSnap.data() as { createdAt?: string }) : null;
      const recipient = recipientSnap.exists
        ? (recipientSnap.data() as { tier: string; deletionScheduledFor?: string; createdAt?: string })
        : null;
      const access = accessSnap.exists ? (accessSnap.data() as GameAccessRecord) : null;
      const refusal =
        erasedIncarnation(sender, fenceAt(senderFence)) ||
        erasedIncarnation(recipient, fenceAt(recipientFence)) ||
        !recipientEligible(recipient)
          ? 'ineligible'
          : !access || !ownerMatches(access, existing.senderUid, existing.accessRevision) || gameSnap.data()?.trash
            ? 'stale_owner'
            : null;
      if (refusal || !access) {
        // A settling handover that cannot complete must not block the slug.
        if (existing.status === 'settling') tx.set(ref, { ...existing, status: 'cancelled' });
        return refusal ?? 'stale_owner';
      }

      // Idle only: a live build/write or opening round blocks this.
      const busy =
        activeSnap.docs.some((doc) =>
          isActiveBuildRound(doc.data() as { state?: JobState; transitions?: JobTransition[] }),
        ) || (gameSnap.data()?.recoveryAdmission?.until ?? 0) > Date.parse(at);
      if (busy) return 'busy';

      tx.set(accessRef, transferredAccess(access, recipientUid, at));
      // Revokes the sender's round channel, session, upload and opener tokens.
      for (const doc of newestRounds(activeSnap.docs)) {
        const current = (doc.data() as { roundGeneration?: number }).roundGeneration;
        tx.update(doc.ref, { roundGeneration: revokedRoundGeneration(current) });
      }
      // Stale sender lock: retire it for a fresh one next time.
      if (agentKeySnap.exists) tx.delete(agentKeyRef);
      // The recipient never opted into the sender's autonomy consent.
      if (gameSnap.data()?.autonomy !== undefined) tx.update(gameRef, { autonomy: FieldValue.delete() });

      const accepted: GameTransferInvitation = {
        ...existing,
        status: 'accepted',
        respondedAt: existing.respondedAt ?? at,
      };
      tx.set(ref, accepted);
      return accepted;
    });
  }

  async beginGameTransferSettlement(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
    settleMs?: number,
  ): Promise<GameTransferInvitation | 'ineligible' | 'stale_owner' | null> {
    const ref = this.doc(slug);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? (snap.data() as GameTransferInvitation) : null;
      if (!existing || existing.recipientUid !== recipientUid) return null;
      if (!answersInvitation(existing, invitationId)) return null;
      if (existing.status === 'settling' || existing.status === 'accepted') return existing;
      if (!isPending(existing, at)) return null;
      const users = this.db.collection('users');
      const [senderFence, recipientFence, senderSnap, recipientSnap, accessSnap] = await Promise.all([
        tx.get(this.erasureFence(existing.senderUid)),
        tx.get(this.erasureFence(recipientUid)),
        tx.get(users.doc(existing.senderUid)),
        tx.get(users.doc(recipientUid)),
        tx.get(this.db.collection('gameAccess').doc(slug)),
      ]);
      const sender = senderSnap.exists ? (senderSnap.data() as { createdAt?: string }) : null;
      const recipient = recipientSnap.exists
        ? (recipientSnap.data() as { tier: string; deletionScheduledFor?: string; createdAt?: string })
        : null;
      if (erasedIncarnation(sender, fenceAt(senderFence))) return 'ineligible';
      if (erasedIncarnation(recipient, fenceAt(recipientFence)) || !recipientEligible(recipient)) return 'ineligible';
      const access = accessSnap.exists ? (accessSnap.data() as GameAccessRecord) : null;
      if (!access || !ownerMatches(access, existing.senderUid, existing.accessRevision)) return 'stale_owner';
      const settling = settlingInvitation(existing, at, settleMs);
      tx.set(ref, settling);
      return settling;
    });
  }

  async cancelGameTransferInvitation(
    slug: string,
    senderUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null> {
    const ref = this.doc(slug);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? (snap.data() as GameTransferInvitation) : null;
      if (!isOpen(existing, at) || settleDue(existing, at) || existing.senderUid !== senderUid) return null;
      if (!answersInvitation(existing, invitationId)) return null;
      const updated: GameTransferInvitation = { ...existing, status: 'cancelled', respondedAt: at };
      tx.set(ref, updated);
      return updated;
    });
  }

  async rejectGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null> {
    const ref = this.doc(slug);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists ? (snap.data() as GameTransferInvitation) : null;
      if (!isPending(existing, at) || existing.recipientUid !== recipientUid) return null;
      if (!answersInvitation(existing, invitationId)) return null;
      const updated: GameTransferInvitation = { ...existing, status: 'rejected', respondedAt: at };
      tx.set(ref, updated);
      return updated;
    });
  }

  // A plain `.limit()` can return only stale rows, hiding an active one.

  // Pages by document-snapshot cursor instead -- no composite index needed.

  // No cap: a partial scan can silently drop a real invitation.
  private static readonly PAGE_SIZE = 200;

  async listPendingGameTransfersForRecipient(uid: string, at: string): Promise<GameTransferInvitation[]> {
    const active: GameTransferInvitation[] = [];
    for (const status of ['pending', 'settling'] as const) {
      await this.collectRecipientRows(uid, status, at, active);
    }
    return active;
  }

  private async collectRecipientRows(
    uid: string,
    status: 'pending' | 'settling',
    at: string,
    active: GameTransferInvitation[],
  ): Promise<void> {
    const base = this.db.collection('gameTransfers').where('recipientUid', '==', uid).where('status', '==', status);
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    for (;;) {
      const page = cursor
        ? base.startAfter(cursor).limit(FirestoreGameTransferStore.PAGE_SIZE)
        : base.limit(FirestoreGameTransferStore.PAGE_SIZE);
      const snap = await page.get();
      if (snap.empty) break;
      for (const doc of snap.docs) {
        const invite = doc.data() as GameTransferInvitation;
        if (isOpen(invite, at)) active.push(invite);
      }
      cursor = snap.docs[snap.docs.length - 1];
      if (snap.size < FirestoreGameTransferStore.PAGE_SIZE) break;
    }
  }
}
