import type { GameAccessRecord } from '../records/game-access.js';
import type { GameTransferInvitation } from '../records/game-transfer.js';

export const clone = (invite: GameTransferInvitation): GameTransferInvitation => ({ ...invite });

// Whether a response is answering the invitation it names.

// An id-less caller matches only a pre-migration row.
export function answersInvitation(invite: GameTransferInvitation, invitationId: string | undefined): boolean {
  if (invitationId === undefined) return invite.invitationId === undefined;
  return invite.invitationId === invitationId;
}

// No canonical record: never current, whatever revision was sent.
export function ownerMatches(access: GameAccessRecord, uid: string, revision: number): boolean {
  return access.ownerUid === uid && access.accessRevision === revision;
}

// The fence belongs to an incarnation, not to a uid.

// The fence document carries when the erasure began, or nothing.
export function fenceAt(snap: { exists: boolean; data: () => unknown }): string | null {
  return snap.exists ? ((snap.data() as { at?: string }).at ?? null) : null;
}

// Recheck eligibility at commit time; erasure races are fenced separately.
export function recipientEligible(recipient: { tier: string; deletionScheduledFor?: string } | null): boolean {
  if (!recipient) return true;
  return recipient.tier !== 'blocked' && !recipient.deletionScheduledFor;
}

// Bounded because one transaction caps its writes, and round keys expire anyway.
export const MAX_REVOKED_ROUNDS_PER_TRANSFER = 200;

// Newest first, so the bound keeps rounds that may hold a key.
export function newestRounds<T extends { data: () => unknown }>(docs: readonly T[]): T[] {
  return [...docs]
    .sort((a, b) => {
      const left = a.data() as { createdAt?: string; jobId?: number };
      const right = b.data() as { createdAt?: string; jobId?: number };
      return (right.createdAt ?? '').localeCompare(left.createdAt ?? '') || (right.jobId ?? 0) - (left.jobId ?? 0);
    })
    .slice(0, MAX_REVOKED_ROUNDS_PER_TRANSFER);
}
