// GO-02 pending game-transfer invitation: one per slug at a time.

import { randomUUID } from 'node:crypto';

// 'settling': accepted, ownership moves at effectiveAt unless the sender cancels.
export type GameTransferStatus = 'pending' | 'settling' | 'accepted' | 'cancelled' | 'rejected' | 'expired';

export interface GameTransferInvitation {
  slug: string;

  // Identifies this invitation, not the slug it is about.

  // A slug outlives any one offer; a response names one.
  invitationId: string;
  senderUid: string;
  recipientUid: string;
  status: GameTransferStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt?: string;
  // When an accepted transfer takes effect; set on accept.
  effectiveAt?: string;
  // The access revision this invitation was created against; acceptance re-checks it.
  accessRevision: number;
}

export const TRANSFER_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// The sender's window to cancel an accepted transfer.
export const TRANSFER_SETTLE_MS = 24 * 60 * 60 * 1000;

export function newTransferInvitation(
  slug: string,
  senderUid: string,
  recipientUid: string,
  accessRevision: number,
  at: string,
): GameTransferInvitation {
  return {
    slug,
    invitationId: randomUUID(),
    senderUid,
    recipientUid,
    accessRevision,
    status: 'pending',
    createdAt: at,
    expiresAt: new Date(Date.parse(at) + TRANSFER_INVITE_TTL_MS).toISOString(),
  };
}

// No sweep writes expiry; a stale pending row just reads as over.
export function effectiveStatus(invite: GameTransferInvitation, at: string): GameTransferStatus {
  if (invite.status === 'pending' && invite.expiresAt <= at) return 'expired';
  return invite.status;
}

export function isPending(invite: GameTransferInvitation | null, at: string): invite is GameTransferInvitation {
  return invite !== null && effectiveStatus(invite, at) === 'pending';
}

// Pending or settling: the slug has a live handover either way.
export function isOpen(invite: GameTransferInvitation | null, at: string): invite is GameTransferInvitation {
  return invite !== null && (invite.status === 'settling' || isPending(invite, at));
}

export function settleDue(invite: GameTransferInvitation, at: string): boolean {
  return invite.status === 'settling' && invite.effectiveAt !== undefined && invite.effectiveAt <= at;
}

export function settlingInvitation(
  invite: GameTransferInvitation,
  at: string,
  settleMs = TRANSFER_SETTLE_MS,
): GameTransferInvitation {
  const effectiveAt = new Date(Date.parse(at) + settleMs).toISOString();
  return { ...invite, status: 'settling', respondedAt: at, effectiveAt };
}
