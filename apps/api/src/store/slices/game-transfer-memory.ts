import { transferredAccess, erasedIncarnation, type GameAccessRecord } from '../records/game-access.js';
import {
  effectiveStatus,
  isOpen,
  isPending,
  newTransferInvitation,
  settleDue,
  settlingInvitation,
  type GameTransferInvitation,
} from '../records/game-transfer.js';
import type { GameTransferStore } from './game-transfer.js';
import { answersInvitation, clone, ownerMatches, recipientEligible } from './game-transfer-rules.js';

export class InMemoryGameTransferStore implements GameTransferStore {
  // Not private -- deleteAccountIdentity reaches across this on erasure.
  transfers = new Map<string, GameTransferInvitation>();

  constructor(
    private erasedAt: (uid: string) => string | null = () => null,
    private getGameAccess: (slug: string) => GameAccessRecord | null = () => null,
    private getUser: (uid: string) => { tier: string; deletionScheduledFor?: string; createdAt?: string } | null = () =>
      null,
    private getRecipientCodeOwner: (code: string) => string | null = () => null,
    private writeGameAccess: (slug: string, record: GameAccessRecord) => void = () => {},
    private hasActiveBuildRound: (slug: string) => boolean = () => false,
    // A held lease means a round could still open under the sender.
    private hasActiveCheckoutRecovery: (slug: string, now: number) => Promise<boolean> = () => Promise.resolve(false),
    // Stale sender lock: retire it for a fresh one next time.
    private retireGameAgentKey: (slug: string) => void = () => {},
    // The recipient never opted into the sender's autonomy consent.
    private resetGameAutonomy: (slug: string) => void = () => {},
    // Revokes the sender's round channel, session, upload and opener tokens.
    private revokeRoundCapabilities: (slug: string) => void = () => {},
    // Same write as the access change; neither lands alone.
    private invalidateShelf: (ownerUid: string, at: string) => void = () => {},
  ) {}

  private erased(uid: string): boolean {
    return erasedIncarnation(this.getUser(uid), this.erasedAt(uid));
  }

  async getActiveGameTransfer(slug: string, at: string): Promise<GameTransferInvitation | null> {
    const existing = this.transfers.get(slug);
    if (!existing) return null;
    return { ...clone(existing), status: effectiveStatus(existing, at) };
  }

  async createGameTransferInvitation(
    slug: string,
    senderUid: string,
    recipientUid: string,
    accessRevision: number,
    at: string,
    recipientCode?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner'> {
    if (this.erased(senderUid) || this.erased(recipientUid)) return 'ineligible';
    if (!recipientEligible(this.getUser(recipientUid))) return 'ineligible';
    if (recipientCode !== undefined && this.getRecipientCodeOwner(recipientCode) !== recipientUid) return 'ineligible';
    const access = this.getGameAccess(slug);
    if (!access || !ownerMatches(access, senderUid, accessRevision)) return 'stale_owner';

    // A pending row from a superseded owner does not block this one.
    const existing = this.transfers.get(slug) ?? null;
    const existingCurrent = existing !== null && ownerMatches(access, existing.senderUid, existing.accessRevision);
    if (existingCurrent && isOpen(existing, at)) return 'busy';

    const invite = newTransferInvitation(slug, senderUid, recipientUid, accessRevision, at);
    this.transfers.set(slug, invite);
    return clone(invite);
  }

  async acceptGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | 'busy' | 'ineligible' | 'stale_owner' | null> {
    const existing = this.transfers.get(slug) ?? null;
    if (!existing || existing.recipientUid !== recipientUid) return null;
    if (!answersInvitation(existing, invitationId)) return null;
    if (existing.status === 'accepted') return clone(existing);
    if (existing.status === 'settling' && !settleDue(existing, at)) return clone(existing);
    if (existing.status !== 'settling' && !isPending(existing, at)) return null;

    const access = this.getGameAccess(slug);
    const refusal =
      this.erased(existing.senderUid) || this.erased(recipientUid) || !recipientEligible(this.getUser(recipientUid))
        ? 'ineligible'
        : !access || !ownerMatches(access, existing.senderUid, existing.accessRevision)
          ? 'stale_owner'
          : null;
    if (refusal || !access) {
      // A settling handover that cannot complete must not block the slug.
      if (existing.status === 'settling') this.transfers.set(slug, { ...existing, status: 'cancelled' });
      return refusal ?? 'stale_owner';
    }

    // Idle only: a live build/write or opening round blocks this.
    if (this.hasActiveBuildRound(slug) || (await this.hasActiveCheckoutRecovery(slug, Date.parse(at)))) return 'busy';

    // The await let other writers in; `existing` may be stale.
    const current = this.transfers.get(slug) ?? null;
    if (current !== existing || (!isPending(current, at) && !settleDue(current, at))) return null;

    this.writeGameAccess(slug, transferredAccess(access, recipientUid, at));
    this.invalidateShelf(existing.senderUid, at);
    this.invalidateShelf(recipientUid, at);
    this.retireGameAgentKey(slug);
    this.resetGameAutonomy(slug);
    this.revokeRoundCapabilities(slug);
    const accepted: GameTransferInvitation = {
      ...existing,
      status: 'accepted',
      respondedAt: existing.respondedAt ?? at,
    };
    this.transfers.set(slug, accepted);
    return clone(accepted);
  }

  async beginGameTransferSettlement(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
    settleMs?: number,
  ): Promise<GameTransferInvitation | 'ineligible' | 'stale_owner' | null> {
    const existing = this.transfers.get(slug) ?? null;
    if (!existing || existing.recipientUid !== recipientUid) return null;
    if (!answersInvitation(existing, invitationId)) return null;
    if (existing.status === 'settling' || existing.status === 'accepted') return clone(existing);
    if (!isPending(existing, at)) return null;
    if (this.erased(existing.senderUid) || this.erased(recipientUid)) return 'ineligible';
    if (!recipientEligible(this.getUser(recipientUid))) return 'ineligible';
    const access = this.getGameAccess(slug);
    if (!access || !ownerMatches(access, existing.senderUid, existing.accessRevision)) return 'stale_owner';
    const settling = settlingInvitation(existing, at, settleMs);
    this.transfers.set(slug, settling);
    return clone(settling);
  }

  async cancelGameTransferInvitation(
    slug: string,
    senderUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null> {
    const existing = this.transfers.get(slug) ?? null;
    if (!isOpen(existing, at) || settleDue(existing, at) || existing.senderUid !== senderUid) return null;
    if (!answersInvitation(existing, invitationId)) return null;
    const updated: GameTransferInvitation = { ...existing, status: 'cancelled', respondedAt: at };
    this.transfers.set(slug, updated);
    return clone(updated);
  }

  async rejectGameTransferInvitation(
    slug: string,
    recipientUid: string,
    at: string,
    invitationId?: string,
  ): Promise<GameTransferInvitation | null> {
    const existing = this.transfers.get(slug) ?? null;
    if (!isPending(existing, at) || existing.recipientUid !== recipientUid) return null;
    if (!answersInvitation(existing, invitationId)) return null;
    const updated: GameTransferInvitation = { ...existing, status: 'rejected', respondedAt: at };
    this.transfers.set(slug, updated);
    return clone(updated);
  }

  async listPendingGameTransfersForRecipient(uid: string, at: string): Promise<GameTransferInvitation[]> {
    return [...this.transfers.values()].filter((t) => t.recipientUid === uid && isOpen(t, at)).map(clone);
  }

  // Trashing a game ends any handover still open on it.
  cancelForTrash(slug: string, at: string): void {
    const offer = this.transfers.get(slug);
    if (offer?.status === 'pending' || offer?.status === 'settling') {
      this.transfers.set(slug, { ...offer, status: 'cancelled', respondedAt: at });
    }
  }
}
