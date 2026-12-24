import { LandingStatsStore } from './slices/landing-stats.js';
import { ReleaseAlerts } from './slices/release-alerts.js';
import { OwnShellGames } from './slices/own-shell-games.js';
import { DraftPlayCodes } from './slices/draft-play-codes.js';
import { StepUpStore } from './slices/step-up.js';
import { PlayJournalFacade } from './play-journal-facade.js';
import { InMemoryPlayJournalsStore } from './slices/play-journals.js';
import { InMemoryShelfStore } from './slices/shelf.js';
import type { ShelfDocument } from './records/shelf.js';
import { GuardedGameAccess, GuardedSubmissions, MemoryShelfGuard } from './shelf-guard-memory.js';
import { createShelfMirror, type ShelfMirror } from '../creation/shelf-mirror.js';
import { invalidateTransferInboxCache } from '../creation/transfer-inbox-cache.js';
import type { Store } from '../platform/store.js';
import type { SeedFiles } from '../agent-surface/agent-backend.js';
import type { ProposalState } from '../community/proposal-state.js';
import type { AgentTaskState } from '../platform/agent-state.js';
import type { BuilderKind } from '../creation/builder.js';
import {
  isActiveBuildRound,
  revokedRoundGeneration,
  type AgentSessionTokens,
  type JobTransition,
} from '../creation/job-state.js';
import type { PublicationHealthCheck, PublicationRecord } from '../delivery/games-store.js';
import type { AvatarMode } from '../platform/creator-profile.js';
import type { BuildEvent, SubmissionStatus } from '../platform/submission-status.js';
import type { AccessTokenRecord } from './records/access-tokens.js';
import type { BetaInvite, ClaimBetaInviteResult, CreatedBetaInvite, WaitlistEntry } from './records/access.js';
import type { CreatorAgentKeyRecord, GameAgentKeyRecord } from './records/agent-keys.js';
import type { CreatorMessage, CreatorMessageOrigin } from './records/build-log.js';
import type { CatalogEnrichmentRecord } from './records/catalog-enrichment.js';
import type {
  ContributorBlockRecord,
  GameContributionSettings,
  ProposalRecord,
  SuggestionRecord,
  SuggestionStatus,
} from './records/contribution.js';
import type { JobCostEntry, JobSeedOutcome } from './records/dispatch.js';
import { DELETED_ACCOUNT_UID } from './records/identity.js';
import type {
  AccountIdentityDeletionResult,
  ClaimHandleResult,
  HandleRecord,
  NotificationChannelPatch,
  User,
} from './records/identity.js';
import type { PushSubscriptionRecord, StoredNotification } from './records/notifications.js';
import type { EditorDraftRecord, GameSaveRecord, PlayAffinityRecord, WorldEntryRecord } from './records/player-data.js';
import type { CreationLimits, FeaturedPoolConfig, PublicPlayConfig, UsageCounters } from './records/quota.js';
import type { LandingPagesChange, LandingPagesConfig } from './records/landing-pages.js';
import type {
  AssessmentResolution,
  GameAssessment,
  GameAssessmentHistoryEntry,
  ReReviewRequest,
  ResolutionWriteResult,
  ReviewSweep,
  Scorecard,
} from './records/review.js';
import type { AgentEndedBy, BuilderHandoff, RoundClosedReason } from './records/rounds.js';
import type { GameVoteCounts, PlayerFeedbackRecord } from './records/social.js';
import type { SubmissionRecord } from './records/submission.js';
import type { TelemetryEvent, VisitEvent } from './records/telemetry.js';
import { InMemoryAccessTokensStore } from './slices/access-tokens.js';
import { InMemoryAccessStore } from './slices/access.js';
import { InMemoryAgentKeysStore } from './slices/agent-keys.js';
import { InMemoryGameAdmissionStore } from './slices/game-admission.js';
import { InMemoryBuildLogStore, type ProposalPostResult } from './slices/build-log.js';
import { InMemoryBuildMediaStore } from './slices/build-media.js';
import { InMemoryCatalogEnrichmentStore } from './slices/catalog-enrichment.js';
import { InMemoryCreatorMemoryStore, type CreatorMemoryRecord } from './slices/creator-memory.js';
import { InMemoryCreatorNotesStore, type CreatorNotesRecord } from './slices/creator-notes.js';
import { InMemoryCliChatStore, type CliChatRecord } from './slices/cli-chat.js';
import { InMemoryContributionStore } from './slices/contribution.js';
import { InMemoryDispatchStore, type TransitionGuard } from './slices/dispatch.js';
import { findUserByAppleSubInMemory, setAppleSubInMemory } from './slices/identity-apple-link.js';
import { InMemoryIdentityStore } from './slices/identity.js';
import { InMemoryNotificationsStore } from './slices/notifications.js';
import { InMemoryOAuthStore } from './slices/oauth.js';
import { InMemoryPlayerDataStore } from './slices/player-data.js';
import { MemoryGameTrash } from './slices/game-trash.js';
import { InMemoryPublicationStore } from './slices/publication.js';
import { InMemoryGameAccessStore } from './slices/game-access.js';
import { erasedIncarnation } from './records/game-access.js';
import { InMemoryGameTransferStore, MAX_REVOKED_ROUNDS_PER_TRANSFER } from './slices/game-transfer.js';
import { InMemoryGameTransferProposalStore } from './slices/game-transfer-proposal.js';
import { InMemoryGameEditorInviteStore } from './slices/game-editor-invite.js';
import { InMemoryGameMembershipStore, MAX_REVOKED_ROUNDS_PER_MEMBER } from './slices/game-membership.js';
import { InMemoryGameQuotaStore } from './slices/game-quota.js';
import { editorInviteDocId, isPendingEditorInvite } from './records/game-editor-invite.js';
import { newMembershipAudit } from './records/game-membership-audit.js';
import { InMemoryGlobalQuotaStore } from './slices/quota-global.js';
import { InMemoryDreamQuotaStore } from './slices/quota-dreams.js';
import { InMemoryQuotaStore } from './slices/quota.js';
import { InMemoryReviewSweepStore } from './slices/review-sweeps.js';
import { InMemoryReviewStore } from './slices/review.js';
import type { ModerationFlag } from './records/moderation-flag.js';
import {
  InMemoryModerationFlagStore,
  type RaiseModerationFlagInput,
  type RaisedModerationFlag,
  type ResolveModerationFlagInput,
  type ResolveModerationFlagResult,
} from './slices/moderation-flags.js';
import { InMemoryRoundBudgetStore, type DreamClaimRef, type DreamClaimResult } from './slices/round-budget.js';
import { InMemoryRoundsStore } from './slices/rounds.js';
import { InMemorySocialStore } from './slices/social.js';
import { InMemorySubmissionQueryStore } from './slices/submission-queries.js';
import { InMemorySubmissionStore } from './slices/submission.js';
import { InMemoryTelemetryStore } from './slices/telemetry.js';
import {
  InMemoryDiscoveryJournalStore,
  type DiscoveryRowsStore,
  type DiscoveryRow,
} from './slices/discovery-journal.js';
import type { DailyTelemetryAggregate } from '../platform/telemetry-daily.js';
import { InMemoryWorldEntriesStore } from './slices/world-entries.js';
import type { AssessmentSource, CreatorProposal, VoteValue, WaitlistStatus } from '@gamedevpl/contract';

export class InMemoryStore extends PlayJournalFacade implements Store {
  private identityStore: InMemoryIdentityStore = new InMemoryIdentityStore(
    (uid) => this.gameAccessStore.erasedAt.get(uid) ?? null,
  );
  private shelfGuard = new MemoryShelfGuard(
    () => this.gameAccessStore.access,
    () => this.submissions.values(),
  );
  private submissions: GuardedSubmissions = new GuardedSubmissions(() => this.shelfGuard.hooks());
  private publicationStore = new InMemoryPublicationStore((slug) => this.gameTrash.blocked(slug));
  readonly gameTrash: MemoryGameTrash = new MemoryGameTrash(
    this.submissions,
    this.publicationStore.publications,
    (slug) => this.gameAccessStore.access.get(slug)?.ownerUid,
    (slug, at) => {
      const transfers = this.gameTransferStore.transfers;
      const offer = transfers.get(slug);
      if (offer?.status === 'pending') transfers.set(slug, { ...offer, status: 'cancelled', respondedAt: at });
    },
    (slug) => {
      this.gameAccessStore.access.delete(slug);
      this.gameAdmissionStore.gameAgentKeys.delete(slug);
      this.dropDerivedAccessMany([slug]);
    },
  );
  protected gameAccessStore: InMemoryGameAccessStore = new InMemoryGameAccessStore(
    (uid) => this.identityStore.users.has(uid),
    (ownerUid, at) => this.shelfGuard.tombstoneAt(ownerUid, at),
    (slug) => [...this.submissions.values()].filter((record) => record.slug === slug).map((record) => record.ownerUid),
    new GuardedGameAccess(() => this.shelfGuard.hooks()),
  );
  protected gameTransferStore = new InMemoryGameTransferStore(
    (uid) => this.gameAccessStore.erasedAt.get(uid) ?? null,
    (slug) => (this.gameTrash.blocked(slug) ? null : (this.gameAccessStore.access.get(slug) ?? null)),
    (uid) => this.identityStore.users.get(uid) ?? null,
    (code) => this.identityStore.recipientCodes.get(code)?.uid ?? null,
    (slug, record) => this.gameAccessStore.access.set(slug, record),
    (slug) => [...this.submissions.values()].some((record) => record.slug === slug && isActiveBuildRound(record)),
    (slug, now) => this.submissionStore.hasActiveCheckoutRecovery(slug, now),
    (slug) => this.gameAdmissionStore.gameAgentKeys.delete(slug),
    (slug) => this.contributionStore.gameAutonomy.delete(slug),
    (slug) => {
      for (const record of [...this.submissions.values()]
        .filter((row) => row.slug === slug)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.jobId - a.jobId)
        .slice(0, MAX_REVOKED_ROUNDS_PER_TRANSFER)) {
        const gen = revokedRoundGeneration(record.roundGeneration);
        this.submissions.set(record.jobId, { ...record, roundGeneration: gen });
      }
    },
    (ownerUid, at) => this.shelfGuard.tombstoneAt(ownerUid, at),
  );
  protected gameTransferProposalStore = new InMemoryGameTransferProposalStore(
    (uid) => this.gameAccessStore.erasedAt.get(uid) ?? null,
    (uid) => this.identityStore.users.get(uid) ?? null,
    (slug) => this.gameAccessStore.access.get(slug) ?? null,
  );
  protected gameEditorInviteStore = new InMemoryGameEditorInviteStore(
    (uid) => this.gameAccessStore.erasedAt.get(uid) ?? null,
    (slug) => this.gameAccessStore.access.get(slug) ?? null,
    (uid) => this.identityStore.users.get(uid) ?? null,
    (code) => this.identityStore.recipientCodes.get(code)?.uid ?? null,
    (slug, record) => this.gameAccessStore.access.set(slug, record),
    (ownerUid, at) => this.shelfGuard.tombstoneAt(ownerUid, at),
  );
  private erasedIncarnation = (uid: string) =>
    erasedIncarnation(this.identityStore.users.get(uid) ?? null, this.gameAccessStore.erasedAt.get(uid) ?? null);
  private roundsStore = new InMemoryRoundsStore(this.submissions, this.gameAccessStore.access, this.erasedIncarnation);
  private roundBudgetStore = new InMemoryRoundBudgetStore(this.submissions);
  private dispatchStore = new InMemoryDispatchStore(this.submissions, this.erasedIncarnation);
  protected submissionStore = new InMemorySubmissionStore(
    this.submissions,
    this.publicationStore,
    this.gameTrash.blocked,
  );
  protected gameMembershipStore = new InMemoryGameMembershipStore(
    (slug) => this.gameAccessStore.access.get(slug) ?? null,
    (slug, record) => this.gameAccessStore.access.set(slug, record),
    (slug, recipientUid, at) => {
      const key = editorInviteDocId(slug, recipientUid);
      const existing = this.gameEditorInviteStore.invites.get(key);
      if (existing && isPendingEditorInvite(existing, at)) {
        this.gameEditorInviteStore.invites.set(key, { ...existing, status: 'cancelled', respondedAt: at });
      }
    },
    (slug, uid, cancelActive) => this.revokeMemberActor(slug, uid, cancelActive),
    (slug, action, actorUid, subjectUid, at) => {
      this.gameEditorInviteStore.audits.push(newMembershipAudit(slug, action, actorUid, subjectUid, at));
    },
    (ownerUid, at) => this.shelfGuard.tombstoneAt(ownerUid, at),
  );
  private gameQuotaStore = new InMemoryGameQuotaStore();
  protected submissionQueryStore = new InMemorySubmissionQueryStore(this.submissions);
  // The raw ownerUid query, which is what the document records as ownedCount.
  protected shelfStore = new InMemoryShelfStore(
    this.shelfGuard.shelves,
    (uid) => [...this.submissions.values()].filter((record) => record.ownerUid === uid).length,
  );
  private buildLogStore = new InMemoryBuildLogStore(
    this.submissions,
    this.identityStore.users,
    () => this.quotaStore.getCreationLimits(),
    (slug) => this.contributionStore.gameDreamsOff.get(slug) ?? null,
  );
  protected playJournalsStore = new InMemoryPlayJournalsStore(this.erasedIncarnation);
  protected buildMediaStore = new InMemoryBuildMediaStore(this.submissions);
  private catalogEnrichmentStore = new InMemoryCatalogEnrichmentStore();
  private creatorMemoryStore = new InMemoryCreatorMemoryStore();
  private creatorNotesStore = new InMemoryCreatorNotesStore((jobId) => this.submissions.get(jobId));
  private quotaStore = new InMemoryQuotaStore((uid) => this.identityStore.getUser(uid));
  private globalQuotaStore = new InMemoryGlobalQuotaStore();
  private dreamQuotaStore = new InMemoryDreamQuotaStore((uid) =>
    erasedIncarnation(this.identityStore.users.get(uid) ?? null, this.gameAccessStore.erasedAt.get(uid) ?? null),
  );
  private accessStore = new InMemoryAccessStore();
  private telemetryStore = new InMemoryTelemetryStore();
  private discoveryJournalStore = new InMemoryDiscoveryJournalStore();
  readonly landingStats = new LandingStatsStore();
  readonly releaseAlerts = new ReleaseAlerts();
  readonly ownShellGames = new OwnShellGames();
  readonly draftPlayCodes = new DraftPlayCodes();
  readonly stepUp = new StepUpStore();
  private notificationsStore = new InMemoryNotificationsStore();
  private socialStore = new InMemorySocialStore();
  private reviewStore = new InMemoryReviewStore();
  private moderationFlagStore = new InMemoryModerationFlagStore();
  private reviewSweepStore = new InMemoryReviewSweepStore();
  private playerDataStore = new InMemoryPlayerDataStore();
  private worldEntriesStore = new InMemoryWorldEntriesStore();
  private contributionStore = new InMemoryContributionStore();
  private accessTokensStore = new InMemoryAccessTokensStore();
  private agentKeysStore = new InMemoryAgentKeysStore();
  private gameAdmissionStore = new InMemoryGameAdmissionStore();
  protected oauthStore = new InMemoryOAuthStore();
  private cliChatStore = new InMemoryCliChatStore();

  private revokeMemberActor(slug: string, uid: string, cancelActive: boolean): void {
    let released = false;
    const onSlug = [...this.submissions.values()]
      .filter((record) => record.slug === slug && record.ownerUid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.jobId - a.jobId)
      .slice(0, MAX_REVOKED_ROUNDS_PER_MEMBER);
    for (const record of onSlug) {
      const next = { ...record, roundGeneration: revokedRoundGeneration(record.roundGeneration) };
      if (cancelActive && isActiveBuildRound(record)) {
        next.state = 'canceled';
        released = true;
      }
      this.submissions.set(record.jobId, next);
    }
    if (!released) return;
    this.submissionStore.clearRecoveryAdmission(slug);
    const key = this.gameAdmissionStore.gameAgentKeys.get(slug);
    if (!key?.agentOpenRoundPending) return;
    const copy = { ...key };
    delete copy.agentOpenRoundPending;
    this.gameAdmissionStore.gameAgentKeys.set(slug, copy);
  }

  getUser(uid: string) {
    return this.identityStore.getUser(uid);
  }
  async getUserByHandle(handle: string): Promise<User | null> {
    return this.identityStore.getUserByHandle(handle);
  }
  async getHandleReservation(handle: string): Promise<HandleRecord | null> {
    return this.identityStore.getHandleReservation(handle);
  }
  async claimHandle(uid: string, handle: string, at: string): Promise<ClaimHandleResult> {
    return this.identityStore.claimHandle(uid, handle, at);
  }
  async updateCreatorProfile(
    uid: string,
    patch: { profileName?: string; bio?: string; avatarMode?: AvatarMode },
  ): Promise<User | null> {
    return this.identityStore.updateCreatorProfile(uid, patch);
  }
  async releaseCreatorHandles(uid: string, at: string): Promise<string[]> {
    return this.identityStore.releaseCreatorHandles(uid, at);
  }

  async deleteAccountIdentity(uid: string, at: string): Promise<AccountIdentityDeletionResult> {
    // Fence first: a writer racing this erasure is refused, not scrubbed afterwards.
    await this.gameAccessStore.beginAccountErasure(uid, at);
    await Promise.all([this.releaseAlerts.erase(uid), this.draftPlayCodes.erase(uid), this.stepUp.erase(uid)]);
    const user = this.identityStore.users.get(uid);
    const owned = [...this.submissions.values()].filter((submission) => submission.ownerUid === uid);
    const publishedSlugs = owned
      .filter((submission) => Boolean(submission.publishedAt && submission.slug))
      .map((submission) => submission.slug!)
      .sort();
    const unpublishedSlugs = owned
      .filter((submission) => !submission.publishedAt && submission.slug)
      .map((submission) => submission.slug!)
      .sort();

    for (const submission of owned) {
      this.submissions.set(submission.jobId, {
        ...submission,
        ownerUid: DELETED_ACCOUNT_UID,
        ...(!submission.publishedAt ? { abandonedAt: submission.abandonedAt ?? at, draftSharedAt: undefined } : {}),
      });
    }

    for (const [key, reservation] of [...this.identityStore.handles]) {
      if (reservation.uid === uid || reservation.previousUid === uid) this.identityStore.handles.delete(key);
    }
    if (user?.recipientCode) this.identityStore.recipientCodes.delete(user.recipientCode);
    for (const [slug, transfer] of [...this.gameTransferStore.transfers]) {
      if (transfer.senderUid === uid || transfer.recipientUid === uid) {
        this.gameTransferStore.transfers.delete(slug);
        invalidateTransferInboxCache(this, transfer.recipientUid);
      }
    }
    await this.gameTransferProposalStore.eraseTransferProposalsForUid(uid, at);
    for (const [key, counters] of [...this.quotaStore.usage]) {
      void counters;
      if (key.startsWith(`${uid}:`)) this.quotaStore.usage.delete(key);
    }
    this.accessStore.waitlist.delete(uid);
    if (user?.email) {
      const email = user.email.toLowerCase();
      for (const [key, entry] of [...this.accessStore.waitlist]) {
        if (entry.email?.toLowerCase() === email) this.accessStore.waitlist.delete(key);
      }
    }
    for (const [id, invite] of [...this.accessStore.betaInvites]) {
      if (invite.createdByUid === uid || invite.claimedUid === uid) this.accessStore.betaInvites.delete(id);
    }
    this.notificationsStore.notifications.delete(uid);
    this.notificationsStore.operatorAlertsSent.delete(uid);
    this.notificationsStore.pushSubs.delete(uid);
    this.playerDataStore.gameSaves.delete(uid);
    this.playerDataStore.editorDrafts.delete(uid);
    this.playerDataStore.playAffinity.delete(uid);
    await this.discoveryJournalStore.deleteDiscoveryRows(uid);
    for (const [tokenId, record] of [...this.accessTokensStore.accessTokens]) {
      if (record.uid === uid) this.accessTokensStore.accessTokens.delete(tokenId);
    }
    await this.eraseMemberFromAllGameAccess(uid, at);
    await this.gameEditorInviteStore.cancelPendingEditorInvitesForUid(uid, at);
    for (const [slug, record] of [...this.gameAdmissionStore.gameAgentKeys]) {
      if (record.ownerUid === uid) this.gameAdmissionStore.gameAgentKeys.delete(slug);
    }
    this.agentKeysStore.creatorAgentKeys.delete(uid);
    this.cliChatStore.chats.delete(uid);
    this.creatorNotesStore.notes.delete(uid);
    for (const [id, suggestion] of [...this.contributionStore.suggestions]) {
      if (suggestion.ownerUid === uid) {
        this.contributionStore.suggestions.set(id, { ...suggestion, ownerUid: null, updatedAt: at });
      }
    }
    for (const [clientId, client] of [...this.oauthStore.oauthClients]) {
      if (client.ownerUid === uid) this.oauthStore.oauthClients.set(clientId, { ...client, ownerUid: undefined });
    }
    await this.oauthStore.eraseOAuthDeviceAuthorizations(uid);
    const grantIds = new Set<string>();
    for (const [grantId, grant] of [...this.oauthStore.oauthGrants]) {
      if (grant.ownerUid !== uid) continue;
      grantIds.add(grantId);
      this.oauthStore.oauthGrants.delete(grantId);
    }
    for (const [tokenId, token] of [...this.oauthStore.oauthAccessTokens]) {
      if (token.ownerUid === uid || grantIds.has(token.grantId)) this.oauthStore.oauthAccessTokens.delete(tokenId);
    }
    for (const [codeId, code] of [...this.oauthStore.oauthAuthCodes]) {
      if (code.ownerUid === uid || (code.grantId && grantIds.has(code.grantId))) {
        this.oauthStore.oauthAuthCodes.delete(codeId);
      }
    }
    for (const [refreshId, grantId] of [...this.oauthStore.oauthRefreshTokenIndex]) {
      if (grantIds.has(grantId)) this.oauthStore.oauthRefreshTokenIndex.delete(refreshId);
    }
    for (const slug of [...publishedSlugs, ...unpublishedSlugs]) this.contributionStore.gameAutonomy.delete(slug);
    this.identityStore.users.delete(uid);

    this.dropDerivedAccessMany([...publishedSlugs, ...unpublishedSlugs]);
    return { publishedSlugs, unpublishedSlugs };
  }

  async scheduleAccountDeletion(uid: string, requestedAt: string, scheduledFor: string): Promise<User | null> {
    return this.identityStore.scheduleAccountDeletion(uid, requestedAt, scheduledFor);
  }

  async cancelAccountDeletion(uid: string): Promise<boolean> {
    return this.identityStore.cancelAccountDeletion(uid);
  }

  async listAccountsDueForDeletion(at: string, limit: number): Promise<User[]> {
    return this.identityStore.listAccountsDueForDeletion(at, limit);
  }

  async findUserByEmail(email: string): Promise<User | null> {
    return this.identityStore.findUserByEmail(email);
  }

  async upsertUser(userData: Partial<User> & { uid: string }): Promise<User> {
    return this.identityStore.upsertUser(userData);
  }

  async setEmailUnsubscribed(uid: string, at: string | null): Promise<void> {
    return this.identityStore.setEmailUnsubscribed(uid, at);
  }

  async setDigestOptOut(uid: string, at: string | null): Promise<void> {
    return this.identityStore.setDigestOptOut(uid, at);
  }

  async setProposalsMuted(uid: string, at: string | null): Promise<void> {
    return this.identityStore.setProposalsMuted(uid, at);
  }

  async readProposalsMutedAt(uid: string): Promise<string | null> {
    return this.identityStore.readProposalsMutedAt(uid);
  }

  async setNotificationChannels(uid: string, patch: NotificationChannelPatch): Promise<void> {
    return this.identityStore.setNotificationChannels(uid, patch);
  }

  async setDiscoveryJournal(uid: string, since: string | null): Promise<void> {
    const existing = this.identityStore.users.get(uid);
    if (existing) this.identityStore.users.set(uid, { ...existing, discoveryJournalSince: since });
  }

  async listDiscoveryJournalAccounts(): Promise<User[]> {
    return [...this.identityStore.users.values()].filter((user) => user.discoveryJournalSince);
  }

  async appendDiscoveryRows(rows: Parameters<DiscoveryRowsStore['appendDiscoveryRows']>[0]): Promise<void> {
    return this.discoveryJournalStore.appendDiscoveryRows(rows);
  }

  async listDiscoveryRows(uid: string, opts?: { slug?: string; limit?: number }): Promise<DiscoveryRow[]> {
    return this.discoveryJournalStore.listDiscoveryRows(uid, opts);
  }

  async deleteDiscoveryRows(uid: string): Promise<number> {
    return this.discoveryJournalStore.deleteDiscoveryRows(uid);
  }

  async ensureRecipientCode(uid: string, at: string): Promise<string | null> {
    return this.identityStore.ensureRecipientCode(uid, at);
  }

  async rotateRecipientCode(uid: string, at: string): Promise<string | null> {
    return this.identityStore.rotateRecipientCode(uid, at);
  }

  async getUserByRecipientCode(code: string): Promise<User | null> {
    return this.identityStore.getUserByRecipientCode(code);
  }

  findUserByAppleSub = async (sub: string) => findUserByAppleSubInMemory(this.identityStore.users, sub);
  setAppleSub = async (uid: string, sub: string) => setAppleSubInMemory(this.identityStore.users, uid, sub);

  // Constructed with `this`: the mirror rebuilds from this store's own reads.
  protected shelfMirror: ShelfMirror = createShelfMirror({ store: this, now: () => Date.now() });
  protected override afterSubmissionWrite = this.shelfMirror.afterJobWrite;

  async getShelf(ownerUid: string): Promise<ShelfDocument | null> {
    return this.shelfStore.getShelf(ownerUid);
  }

  async putShelf(ownerUid: string, shelf: ShelfDocument): Promise<void> {
    return this.shelfStore.putShelf(ownerUid, shelf);
  }

  async putShelfIfUnchanged(ownerUid: string, shelf: ShelfDocument, expectedSeq: number): Promise<boolean> {
    return this.shelfStore.putShelfIfUnchanged(ownerUid, shelf, expectedSeq);
  }

  async tombstoneShelf(ownerUid: string, builtAt: string): Promise<void> {
    return this.shelfStore.tombstoneShelf(ownerUid, builtAt);
  }

  async deleteShelf(ownerUid: string): Promise<void> {
    return this.shelfStore.deleteShelf(ownerUid);
  }

  async countSubmissionsByOwner(ownerUid: string): Promise<number> {
    return this.shelfStore.countSubmissionsByOwner(ownerUid);
  }

  async listStaleShelfOwners(builtBefore: string, limit: number): Promise<string[]> {
    return this.shelfStore.listStaleShelfOwners(builtBefore, limit);
  }

  async rebuildShelf(ownerUid: string): Promise<boolean> {
    // The mirror swallows its own errors, so the answer is the only failure signal.
    return (await this.shelfMirror.rebuild(ownerUid)) !== null;
  }

  async createSubmission(jobId: number, ownerUid: string, title: string): Promise<SubmissionRecord> {
    const record = await this.submissionStore.createSubmission(jobId, ownerUid, title);
    await this.shelfMirror.rebuild(ownerUid);
    return record;
  }

  async getSubmission(jobId: number): Promise<SubmissionRecord | null> {
    return this.submissionStore.getSubmission(jobId);
  }

  async setSubmissionNotifiedStatus(jobId: number, status: SubmissionStatus): Promise<void> {
    await this.submissionStore.setSubmissionNotifiedStatus(jobId, status);
    await this.afterSubmissionWrite(jobId);
  }

  async setSubmissionLastStatus(jobId: number, status: SubmissionStatus): Promise<void> {
    await this.submissionStore.setSubmissionLastStatus(jobId, status);
    await this.afterSubmissionWrite(jobId);
  }

  async recordJobTransition(jobId: number, transition: JobTransition, guard?: TransitionGuard): Promise<boolean> {
    const moved = await this.dispatchStore.recordJobTransition(jobId, transition, guard);
    if (moved) await this.afterSubmissionWrite(jobId);
    return moved;
  }

  async takeOverAgentRound(jobId: number, uid: string, generation: number, at: string): Promise<boolean> {
    return this.roundsStore.takeOverAgentRound(jobId, uid, generation, at);
  }

  async bumpRoundGeneration(jobId: number, reason?: RoundClosedReason): Promise<number | null> {
    return this.roundsStore.bumpRoundGeneration(jobId, reason);
  }

  async pinRoundKitEngineRef(jobId: number, engineRef: string, replace = false): Promise<string | null> {
    return this.roundsStore.pinRoundKitEngineRef(jobId, engineRef, replace);
  }

  async requestBuilderHandoff(
    jobId: number,
    to: BuilderKind,
    requestedAt: string,
    awaitsAgentAck = true,
    requestedByUid?: string,
  ): Promise<boolean> {
    return this.roundsStore.requestBuilderHandoff(jobId, to, requestedAt, awaitsAgentAck, requestedByUid);
  }

  async claimSeal(jobId: number, at: string): Promise<SubmissionRecord | null> {
    return this.roundsStore.claimSeal(jobId, at);
  }

  async acknowledgeBuilderHandoff(jobId: number, at: string, generation?: number): Promise<BuilderHandoff | null> {
    return this.roundsStore.acknowledgeBuilderHandoff(jobId, at, generation);
  }

  async clearBuilderHandoff(jobId: number): Promise<void> {
    return this.roundsStore.clearBuilderHandoff(jobId);
  }

  async ensureRoundGeneration(jobId: number): Promise<number | null> {
    return this.roundsStore.ensureRoundGeneration(jobId);
  }

  async clearAgentEnded(jobId: number): Promise<void> {
    return this.roundsStore.clearAgentEnded(jobId);
  }

  async setSubmissionAgentState(jobId: number, agentState: AgentTaskState, ref: string): Promise<void> {
    return this.roundsStore.setSubmissionAgentState(jobId, agentState, ref);
  }

  async setRoundBuilder(jobId: number, builder: BuilderKind, options?: { resetRoundBudget?: boolean }): Promise<void> {
    return this.roundsStore.setRoundBuilder(jobId, builder, options);
  }

  async setSubmissionSeed(jobId: number, seed: SeedFiles | null, generation?: number): Promise<void> {
    return this.roundsStore.setSubmissionSeed(jobId, seed, generation);
  }

  async setSeedStatus(jobId: number, status: 'pending' | 'unavailable', generation?: number): Promise<void> {
    return this.roundsStore.setSeedStatus(jobId, status, generation);
  }

  async incrementSeedRegenerations(jobId: number, generation?: number): Promise<number> {
    return this.roundBudgetStore.incrementSeedRegenerations(jobId, generation);
  }

  async incrementRoundDeliveryCount(jobId: number, generation?: number): Promise<number> {
    return this.roundBudgetStore.incrementRoundDeliveryCount(jobId, generation);
  }

  async incrementRoundTypecheckPreflightRefusals(jobId: number, generation?: number): Promise<number> {
    return this.roundBudgetStore.incrementRoundTypecheckPreflightRefusals(jobId, generation);
  }

  async setRoundTypecheckPreflightBypassErrors(
    jobId: number,
    message: string | null,
    generation?: number,
  ): Promise<void> {
    return this.roundBudgetStore.setRoundTypecheckPreflightBypassErrors(jobId, message, generation);
  }
  async setGateHold(...args: Parameters<InMemoryRoundBudgetStore['setGateHold']>): Promise<void> {
    return this.roundBudgetStore.setGateHold(...args);
  }
  async incrementRoundSubmitAttempts(jobId: number, generation?: number): Promise<number> {
    return this.roundBudgetStore.incrementRoundSubmitAttempts(jobId, generation);
  }
  async reserveVisualTarget(jobId: number, generation: number, max: number): Promise<number | null> {
    return this.roundBudgetStore.reserveVisualTarget(jobId, generation, max);
  }
  async releaseVisualTarget(jobId: number, generation: number): Promise<void> {
    return this.roundBudgetStore.releaseVisualTarget(jobId, generation);
  }
  async incrementRoundPreflightRefusal(jobId: number, kind: 'audio' | 'symbols', generation?: number): Promise<number> {
    return this.roundBudgetStore.incrementRoundPreflightRefusal(jobId, kind, generation);
  }
  async setRoundLastGateMetricKey(jobId: number, key: string): Promise<void> {
    return this.roundBudgetStore.setRoundLastGateMetricKey(jobId, key);
  }
  async claimGateRepair(jobId: number, version: string, at: string, roundGeneration: number): Promise<boolean> {
    return this.roundBudgetStore.claimGateRepair(jobId, version, at, roundGeneration);
  }
  async claimDreamRun(jobId: number, version: string, at: string, roundGeneration: number): Promise<DreamClaimResult> {
    return this.roundBudgetStore.claimDreamRun(jobId, version, at, roundGeneration);
  }
  async finishDreamRun(jobId: number, claim: DreamClaimRef, at: string): Promise<void> {
    return this.roundBudgetStore.finishDreamRun(jobId, claim, at);
  }
  async allocateJobId(): Promise<number> {
    return this.dispatchStore.allocateJobId();
  }

  async recordDispatch(
    jobId: number,
    dispatch: {
      backend: string;
      ref: string;
      workspace?: string;
      seedWorkspace?: string;
      credentialRef?: string;
      memoryOwnerUid?: string;
    },
  ): Promise<void> {
    return this.dispatchStore.recordDispatch(jobId, dispatch);
  }

  async clearDispatchSeedWorkspace(jobId: number): Promise<void> {
    return this.dispatchStore.clearDispatchSeedWorkspace(jobId);
  }

  async recordSeedOutcome(jobId: number, outcome: JobSeedOutcome): Promise<void> {
    return this.dispatchStore.recordSeedOutcome(jobId, outcome);
  }

  async listSeedOutcomesSince(since: string): Promise<JobSeedOutcome[]> {
    return this.dispatchStore.listSeedOutcomesSince(since);
  }

  async clearMemoryOwner(uid: string): Promise<number> {
    return this.dispatchStore.clearMemoryOwner(uid);
  }

  async recordJobCost(jobId: number, entry: JobCostEntry): Promise<void> {
    return this.dispatchStore.recordJobCost(jobId, entry);
  }

  async setJobCostTokens(jobId: number, ref: string, tokens: AgentSessionTokens): Promise<void> {
    return this.dispatchStore.setJobCostTokens(jobId, ref, tokens);
  }

  async setJobCostFinished(jobId: number, ref: string, finishedAt: string, state: string): Promise<void> {
    return this.dispatchStore.setJobCostFinished(jobId, ref, finishedAt, state);
  }

  async setDispatchWorkspace(jobId: number, workspace: string): Promise<void> {
    return this.dispatchStore.setDispatchWorkspace(jobId, workspace);
  }

  async getPublication(slug: string): Promise<PublicationRecord | null> {
    return this.publicationStore.getPublication(slug);
  }

  async setPublication(record: PublicationRecord): Promise<void> {
    return this.publicationStore.setPublication(record);
  }

  async setPublicationHealthCheck(slug: string, check: PublicationHealthCheck): Promise<boolean> {
    return this.publicationStore.setPublicationHealthCheck(slug, check);
  }

  async takedownPublication(slug: string, reason: string, at: string): Promise<boolean> {
    return this.publicationStore.takedownPublication(slug, reason, at);
  }

  async archivePublication(slug: string, reason: string, at: string): Promise<boolean> {
    return this.publicationStore.archivePublication(slug, reason, at);
  }

  async listPublications(): Promise<PublicationRecord[]> {
    return this.publicationStore.listPublications();
  }

  async listPublicationsWithHealthRequestedSince(since: string): Promise<PublicationRecord[]> {
    return this.publicationStore.listPublicationsWithHealthRequestedSince(since);
  }

  async getCatalogEnrichment(slug: string): Promise<CatalogEnrichmentRecord | null> {
    return this.catalogEnrichmentStore.getCatalogEnrichment(slug);
  }

  async setCatalogEnrichment(record: CatalogEnrichmentRecord): Promise<void> {
    return this.catalogEnrichmentStore.setCatalogEnrichment(record);
  }

  async listCatalogEnrichments(): Promise<CatalogEnrichmentRecord[]> {
    return this.catalogEnrichmentStore.listCatalogEnrichments();
  }

  async getCreatorMemory(ownerUid: string, vendor: string): Promise<CreatorMemoryRecord | null> {
    return this.creatorMemoryStore.getCreatorMemory(ownerUid, vendor);
  }

  async claimCreatorMemory(record: CreatorMemoryRecord): Promise<CreatorMemoryRecord> {
    return this.creatorMemoryStore.claimCreatorMemory(record);
  }

  async listCreatorMemory(ownerUid: string): Promise<CreatorMemoryRecord[]> {
    return this.creatorMemoryStore.listCreatorMemory(ownerUid);
  }

  async deleteCreatorMemory(ownerUid: string, vendor: string): Promise<void> {
    return this.creatorMemoryStore.deleteCreatorMemory(ownerUid, vendor);
  }

  async getCreatorNotes(uid: string): Promise<CreatorNotesRecord | null> {
    return this.creatorNotesStore.getCreatorNotes(uid);
  }

  async setCreatorNotes(record: Omit<CreatorNotesRecord, 'revision'>, basedOn: number): Promise<number> {
    return this.creatorNotesStore.setCreatorNotes(record, basedOn);
  }

  async recordDeliveryNudge(jobId: number): Promise<number> {
    return this.submissionStore.recordDeliveryNudge(jobId);
  }

  async getSubmissionBySlug(slug: string): Promise<SubmissionRecord | null> {
    return this.submissionQueryStore.getSubmissionBySlug(slug);
  }

  async listSubmissionsBySlug(slug: string): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listSubmissionsBySlug(slug);
  }

  async countSubmissionsBySlug(slug: string): Promise<number> {
    return this.submissionQueryStore.countSubmissionsBySlug(slug);
  }

  async getPublishedSubmissionBySlug(slug: string): Promise<SubmissionRecord | null> {
    return this.submissionQueryStore.getPublishedSubmissionBySlug(slug);
  }

  async setSubmissionPublishedAt(jobId: number, at: string): Promise<void> {
    await this.submissionStore.setSubmissionPublishedAt(jobId, at);
    await this.afterSubmissionWrite(jobId);
  }

  async setSubmissionAbandoned(jobId: number, at: string): Promise<void> {
    await this.submissionStore.setSubmissionAbandoned(jobId, at);
    await this.afterSubmissionWrite(jobId);
  }

  async setDraftShared(jobId: number, at: string | null, generation?: number): Promise<void> {
    await this.submissionStore.setDraftShared(jobId, at, generation);
    await this.afterSubmissionWrite(jobId);
  }

  async setModerationBlocked(jobId: number, at: string | null): Promise<void> {
    return this.submissionStore.setModerationBlocked(jobId, at);
  }

  async setSubmissionLocale(jobId: number, locale: string): Promise<void> {
    return this.submissionStore.setSubmissionLocale(jobId, locale);
  }

  async setSubmissionClarificationCount(jobId: number, count: number): Promise<void> {
    return this.submissionStore.setSubmissionClarificationCount(jobId, count);
  }

  async setSubmissionDispatchBrief(jobId: number, brief: string): Promise<void> {
    return this.submissionStore.setSubmissionDispatchBrief(jobId, brief);
  }

  async setSubmissionBrief(
    jobId: number,
    brief: { spec: string; qa: string[]; specIsSystemGenerated?: boolean },
  ): Promise<void> {
    return this.submissionStore.setSubmissionBrief(jobId, brief);
  }

  async appendBuildEvent(
    jobId: number,
    event: Omit<BuildEvent, 'id' | 'createdAt'> & { createdAt?: string },
    options?: { preserveEnded?: boolean; roundGeneration?: number },
  ): Promise<BuildEvent> {
    return this.buildLogStore.appendBuildEvent(jobId, event, options);
  }

  async touchLastAgentSignalAt(
    jobId: number,
    at?: string,
    presence?: { key: string },
    options?: { preserveEnded?: boolean; roundGeneration?: number },
  ): Promise<void> {
    return this.buildLogStore.touchLastAgentSignalAt(jobId, at, presence, options);
  }
  async markAgentEnded(jobId: number, at?: string, by: AgentEndedBy = 'end', generation?: number): Promise<void> {
    return this.buildLogStore.markAgentEnded(jobId, at, by, generation);
  }

  async listBuildEvents(jobId: number, opts?: { limit?: number }): Promise<BuildEvent[]> {
    return this.buildLogStore.listBuildEvents(jobId, opts);
  }

  async countBuildEvents(jobId: number): Promise<number> {
    return this.buildLogStore.countBuildEvents(jobId);
  }

  async appendCreatorMessage(
    jobId: number,
    text: string,
    opts?: {
      origin?: CreatorMessageOrigin;
      delivered?: boolean;
      textLocalized?: string;
      locale?: string;
      dreamsOffer?: true;
    },
  ): Promise<CreatorMessage> {
    return this.buildLogStore.appendCreatorMessage(jobId, text, opts);
  }

  async appendProposalMessage(
    jobId: number,
    claim: DreamClaimRef,
    text: string,
    opts: {
      textLocalized?: string;
      locale?: string;
      proposal: CreatorProposal;
      ownerUid: string;
      slug?: string;
      roundGeneration: number;
      blocked: (job: SubmissionRecord) => boolean;
    },
  ): Promise<ProposalPostResult> {
    return this.buildLogStore.appendProposalMessage(jobId, claim, text, opts);
  }

  async listPendingCreatorMessages(
    jobId: number,
    opts?: { limit?: number; stampEmpty?: boolean },
  ): Promise<CreatorMessage[]> {
    return this.buildLogStore.listPendingCreatorMessages(jobId, opts);
  }

  async listCreatorMessages(
    jobId: number,
    opts?: { limit?: number; excludeProposals?: boolean },
  ): Promise<CreatorMessage[]> {
    return this.buildLogStore.listCreatorMessages(jobId, opts);
  }

  async markCreatorMessagesDelivered(jobId: number, ids: string[], generation?: number): Promise<void> {
    return this.buildLogStore.markCreatorMessagesDelivered(jobId, ids, generation);
  }

  async appendTelemetryEvents(dateStr: string, events: TelemetryEvent[]): Promise<void> {
    return this.telemetryStore.appendTelemetryEvents(dateStr, events);
  }

  async getTelemetryDaily(dateStr: string): Promise<DailyTelemetryAggregate | undefined> {
    return this.telemetryStore.getTelemetryDaily(dateStr);
  }

  async putTelemetryDaily(dateStr: string, aggregate: DailyTelemetryAggregate): Promise<void> {
    return this.telemetryStore.putTelemetryDaily(dateStr, aggregate);
  }

  async listTelemetryEvents(dateStr: string, opts?: { slug?: string; limit?: number }): Promise<TelemetryEvent[]> {
    return this.telemetryStore.listTelemetryEvents(dateStr, opts);
  }

  async appendVisitEvents(dateStr: string, events: VisitEvent[]): Promise<void> {
    return this.telemetryStore.appendVisitEvents(dateStr, events);
  }

  async listVisitEvents(
    dateStr: string,
    opts?: { visitId?: string; limit?: number; type?: VisitEvent['type']; excludeType?: VisitEvent['type'] },
  ): Promise<VisitEvent[]> {
    return this.telemetryStore.listVisitEvents(dateStr, opts);
  }

  async getUsage(uid: string, dateStr: string): Promise<UsageCounters> {
    return this.quotaStore.getUsage(uid, dateStr);
  }

  async listRecentlyPublished(limit: number): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listRecentlyPublished(limit);
  }

  async listActiveSubmissions(): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listActiveSubmissions();
  }

  async listOpenRounds(): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listOpenRounds();
  }

  async listSubmissionsMissingSlug(): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listSubmissionsMissingSlug();
  }

  async listSubmissionsWithDelivery(): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listSubmissionsWithDelivery();
  }

  async listSubmissionsByOwner(ownerUid: string, opts?: { limit?: number }): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listSubmissionsByOwner(ownerUid, opts);
  }

  async listSubmissionsByOwnerAndSlug(ownerUid: string, slug: string): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listSubmissionsByOwnerAndSlug(ownerUid, slug);
  }

  async listOpenRoundsByOwner(ownerUid: string): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listOpenRoundsByOwner(ownerUid);
  }

  async listSubmissionSlugs(): Promise<string[]> {
    return this.submissionQueryStore.listSubmissionSlugs();
  }

  async listQueuedSubmissions(): Promise<SubmissionRecord[]> {
    return this.submissionQueryStore.listQueuedSubmissions();
  }

  async claimDispatchReaperAttempt(jobId: number, at: string): Promise<boolean> {
    return this.dispatchStore.claimDispatchReaperAttempt(jobId, at);
  }

  async claimInitialDispatch(jobId: number, at: string): Promise<boolean> {
    return this.dispatchStore.claimInitialDispatch(jobId, at);
  }

  async checkAndIncrementQuota(
    uid: string,
    dateStr: string,
    limit: number,
    action: keyof UsageCounters,
  ): Promise<{ allowed: boolean; current: number; tier: User['tier'] }> {
    return this.quotaStore.checkAndIncrementQuota(uid, dateStr, limit, action);
  }

  async getGameUsage(slug: string, dateStr: string): Promise<UsageCounters> {
    return this.gameQuotaStore.getGameUsage(slug, dateStr);
  }

  async checkAndIncrementGameQuota(
    slug: string,
    dateStr: string,
    limit: number,
    action: keyof UsageCounters,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.gameQuotaStore.checkAndIncrementGameQuota(slug, dateStr, limit, action);
  }

  async decrementGameQuota(slug: string, dateStr: string, action: keyof UsageCounters): Promise<void> {
    return this.gameQuotaStore.decrementGameQuota(slug, dateStr, action);
  }

  async getCreationLimits(): Promise<CreationLimits | null> {
    return this.quotaStore.getCreationLimits();
  }

  async setCreationLimits(
    patch: Partial<Omit<CreationLimits, 'updatedAt'>>,
    updatedBy: string,
  ): Promise<CreationLimits> {
    return this.quotaStore.setCreationLimits(patch, updatedBy);
  }

  async getPublicPlayConfig(): Promise<PublicPlayConfig | null> {
    return this.quotaStore.getPublicPlayConfig();
  }

  async setPublicPlaySlugs(slugs: string[], updatedBy: string): Promise<PublicPlayConfig> {
    return this.quotaStore.setPublicPlaySlugs(slugs, updatedBy);
  }

  async getFeaturedPoolConfig(): Promise<FeaturedPoolConfig | null> {
    return this.quotaStore.getFeaturedPoolConfig();
  }

  async setFeaturedPoolSlugs(slugs: string[], updatedBy: string): Promise<FeaturedPoolConfig> {
    return this.quotaStore.setFeaturedPoolSlugs(slugs, updatedBy);
  }

  async getLandingPagesConfig(): Promise<LandingPagesConfig | null> {
    return this.quotaStore.getLandingPagesConfig();
  }

  async setLandingPage(slug: string, allowed: boolean, updatedBy: string): Promise<LandingPagesConfig> {
    return this.quotaStore.setLandingPage(slug, allowed, updatedBy);
  }

  async updateLandingPages(change: LandingPagesChange, updatedBy: string): Promise<LandingPagesConfig> {
    return this.quotaStore.updateLandingPages(change, updatedBy);
  }

  // Test seam: an allowlist document as an older console wrote it.
  seedLandingPagesDocument(doc: unknown): void {
    this.quotaStore.seedLandingPagesDocument(doc);
  }

  async getGlobalSubmissionCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalSubmissionCount(dateStr);
  }

  async getGlobalTabCompleteTokenCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalTabCompleteTokenCount(dateStr);
  }

  async checkAndIncrementGlobalSubmissions(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalSubmissions(dateStr, limit);
  }

  async checkAndIncrementGlobalEdits(dateStr: string, limit: number): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalEdits(dateStr, limit);
  }

  async checkAndIncrementGlobalChats(dateStr: string, limit: number): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalChats(dateStr, limit);
  }

  async checkAndIncrementGlobalTabCompleteTokens(
    dateStr: string,
    tokens: number,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalTabCompleteTokens(dateStr, tokens, limit);
  }

  async adjustGlobalTabCompleteTokens(dateStr: string, delta: number): Promise<number> {
    return this.globalQuotaStore.adjustGlobalTabCompleteTokens(dateStr, delta);
  }

  async getGlobalAssistantTokenCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalAssistantTokenCount(dateStr);
  }

  async checkAndIncrementGlobalAssistantTokens(
    dateStr: string,
    tokens: number,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalAssistantTokens(dateStr, tokens, limit);
  }

  async adjustGlobalAssistantTokens(dateStr: string, delta: number): Promise<number> {
    return this.globalQuotaStore.adjustGlobalAssistantTokens(dateStr, delta);
  }

  async getGlobalEditCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalEditCount(dateStr);
  }

  async getGlobalSearchEmbeddingCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalSearchEmbeddingCount(dateStr);
  }

  async checkAndIncrementGlobalSearchEmbeddings(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalSearchEmbeddings(dateStr, limit);
  }

  async getGlobalOptionImageCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalOptionImageCount(dateStr);
  }

  async checkAndIncrementGlobalOptionImages(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalOptionImages(dateStr, limit);
  }

  async getGlobalGateRunCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalGateRunCount(dateStr);
  }

  async checkAndIncrementGlobalGateRuns(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalGateRuns(dateStr, limit);
  }

  async getGlobalSeedCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalSeedCount(dateStr);
  }

  async checkAndIncrementGlobalSeeds(dateStr: string, limit: number): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalSeeds(dateStr, limit);
  }

  getGlobalDreamCount = (dateStr: string) => this.dreamQuotaStore.getGlobalDreamCount(dateStr);
  checkAndIncrementGlobalDreams = (dateStr: string, limit: number, count?: number) =>
    this.dreamQuotaStore.checkAndIncrementGlobalDreams(dateStr, limit, count);
  checkAndIncrementStudioHealthScans = (uid: string, hour: string, limit: number) =>
    this.dreamQuotaStore.checkAndIncrementStudioHealthScans(uid, hour, limit);

  async getGlobalBotCallCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalBotCallCount(dateStr);
  }

  async checkAndIncrementGlobalBotCalls(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalBotCalls(dateStr, limit);
  }

  async getGlobalModerationCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalModerationCount(dateStr);
  }

  async incrementGlobalModerationCalls(dateStr: string, calls: number): Promise<number> {
    return this.globalQuotaStore.incrementGlobalModerationCalls(dateStr, calls);
  }

  async getGlobalManagedBuildCount(dateStr: string): Promise<number> {
    return this.globalQuotaStore.getGlobalManagedBuildCount(dateStr);
  }

  async checkAndIncrementGlobalManagedBuilds(
    dateStr: string,
    limit: number,
  ): Promise<{ allowed: boolean; current: number }> {
    return this.globalQuotaStore.checkAndIncrementGlobalManagedBuilds(dateStr, limit);
  }

  async upsertWaitlistEntry(entry: {
    uid: string;
    email?: string;
    name?: string;
    locale?: string;
  }): Promise<WaitlistEntry> {
    return this.accessStore.upsertWaitlistEntry(entry);
  }

  async getWaitlistEntry(uid: string): Promise<WaitlistEntry | null> {
    return this.accessStore.getWaitlistEntry(uid);
  }

  async isWaitlistApproved(uid: string, email?: string): Promise<boolean> {
    return this.accessStore.isWaitlistApproved(uid, email);
  }

  async setWaitlistStatus(uid: string, status: WaitlistStatus): Promise<WaitlistEntry | null> {
    return this.accessStore.setWaitlistStatus(uid, status);
  }

  async listWaitlistEntries(opts?: { status?: WaitlistStatus; limit?: number }): Promise<WaitlistEntry[]> {
    return this.accessStore.listWaitlistEntries(opts);
  }

  async countWaitlistEntries(status?: WaitlistStatus): Promise<number> {
    return this.accessStore.countWaitlistEntries(status);
  }

  async setWaitlistStatusByEmail(email: string, status: WaitlistStatus): Promise<WaitlistEntry> {
    return this.accessStore.setWaitlistStatusByEmail(email, status);
  }

  async recordBetaInviteAdmission(entry: {
    uid: string;
    email?: string;
    name?: string;
    locale?: string;
  }): Promise<WaitlistEntry> {
    return this.accessStore.recordBetaInviteAdmission(entry);
  }

  async createBetaInvite(createdByUid: string): Promise<CreatedBetaInvite> {
    return this.accessStore.createBetaInvite(createdByUid);
  }

  async listBetaInvites(opts?: { limit?: number }): Promise<BetaInvite[]> {
    return this.accessStore.listBetaInvites(opts);
  }

  async claimBetaInvite(code: string, uid: string): Promise<ClaimBetaInviteResult> {
    return this.accessStore.claimBetaInvite(code, uid);
  }

  async revokeBetaInvite(id: string, revokedByUid: string): Promise<BetaInvite | null> {
    return this.accessStore.revokeBetaInvite(id, revokedByUid);
  }

  async createNotification(
    uid: string,
    notification: Omit<StoredNotification, 'readAt' | 'emailedAt'> & { createdAt?: string },
  ): Promise<{ created: boolean; notification: StoredNotification }> {
    return this.notificationsStore.createNotification(uid, notification);
  }
  async listNotifications(uid: string, opts?: { limit?: number }): Promise<StoredNotification[]> {
    return this.notificationsStore.listNotifications(uid, opts);
  }
  async markNotificationsRead(uid: string, ids: string[] | 'all'): Promise<void> {
    return this.notificationsStore.markNotificationsRead(uid, ids);
  }
  async deleteNotifications(uid: string, ids: string[] | 'all'): Promise<void> {
    return this.notificationsStore.deleteNotifications(uid, ids);
  }
  async markNotificationEmailed(uid: string, id: string, at?: string): Promise<void> {
    return this.notificationsStore.markNotificationEmailed(uid, id, at);
  }
  async listPendingEmailNotifications(opts?: {
    limit?: number;
    createdAfter?: string;
  }): Promise<Array<{ uid: string; notification: StoredNotification }>> {
    return this.notificationsStore.listPendingEmailNotifications(opts);
  }
  async savePushSubscription(uid: string, subscription: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void> {
    return this.notificationsStore.savePushSubscription(uid, subscription);
  }
  async hasPushSubscription(uid: string, endpoint: string): Promise<boolean> {
    return this.notificationsStore.hasPushSubscription(uid, endpoint);
  }
  async listPushSubscriptions(uid: string): Promise<PushSubscriptionRecord[]> {
    return this.notificationsStore.listPushSubscriptions(uid);
  }
  async deletePushSubscription(uid: string, endpoint: string): Promise<void> {
    return this.notificationsStore.deletePushSubscription(uid, endpoint);
  }

  async getVote(slug: string, uid: string): Promise<VoteValue | null> {
    return this.socialStore.getVote(slug, uid);
  }

  async castVote(slug: string, uid: string, value: VoteValue): Promise<GameVoteCounts> {
    return this.socialStore.castVote(slug, uid, value);
  }

  async clearVote(slug: string, uid: string): Promise<GameVoteCounts> {
    return this.socialStore.clearVote(slug, uid);
  }

  async getVoteCounts(slug: string): Promise<GameVoteCounts> {
    return this.socialStore.getVoteCounts(slug);
  }

  async setGameFollow(slug: string, uid: string, at: string): Promise<number> {
    return this.socialStore.setGameFollow(slug, uid, at);
  }

  async clearGameFollow(slug: string, uid: string): Promise<number> {
    return this.socialStore.clearGameFollow(slug, uid);
  }

  async isFollowingGame(slug: string, uid: string): Promise<boolean> {
    return this.socialStore.isFollowingGame(slug, uid);
  }

  async countGameFollowers(slug: string): Promise<number> {
    return this.socialStore.countGameFollowers(slug);
  }

  async listGameFollowers(slug: string, opts?: { limit?: number }): Promise<string[]> {
    return this.socialStore.listGameFollowers(slug, opts);
  }

  async getGameSave(uid: string, slug: string): Promise<GameSaveRecord | null> {
    return this.playerDataStore.getGameSave(uid, slug);
  }

  async putGameSave(uid: string, slug: string, data: string, version: number): Promise<GameSaveRecord> {
    return this.playerDataStore.putGameSave(uid, slug, data, version);
  }

  async deleteGameSave(uid: string, slug: string): Promise<void> {
    return this.playerDataStore.deleteGameSave(uid, slug);
  }

  async listGameSaves(uid: string): Promise<GameSaveRecord[]> {
    return this.playerDataStore.listGameSaves(uid);
  }

  async deleteGameSaves(uid: string): Promise<number> {
    return this.playerDataStore.deleteGameSaves(uid);
  }

  async getEditorDraft(uid: string, slug: string): Promise<EditorDraftRecord | null> {
    return this.playerDataStore.getEditorDraft(uid, slug);
  }

  async putEditorDraft(
    uid: string,
    slug: string,
    content: string,
    expectedRevision?: number,
  ): Promise<{ conflict: false; record: EditorDraftRecord } | { conflict: true; revision: number }> {
    return this.playerDataStore.putEditorDraft(uid, slug, content, expectedRevision);
  }

  async deleteEditorDraft(uid: string, slug: string): Promise<void> {
    return this.playerDataStore.deleteEditorDraft(uid, slug);
  }

  async listEditorDrafts(uid: string): Promise<EditorDraftRecord[]> {
    return this.playerDataStore.listEditorDrafts(uid);
  }

  async deleteEditorDrafts(uid: string): Promise<number> {
    return this.playerDataStore.deleteEditorDrafts(uid);
  }

  async recordPlayAffinity(uid: string, slug: string, at?: string): Promise<PlayAffinityRecord> {
    return this.playerDataStore.recordPlayAffinity(uid, slug, at);
  }

  async listPlayAffinity(uid: string): Promise<PlayAffinityRecord[]> {
    return this.playerDataStore.listPlayAffinity(uid);
  }

  async deletePlayAffinity(uid: string): Promise<number> {
    return this.playerDataStore.deletePlayAffinity(uid);
  }

  async listWorldEntries(worldId: string): Promise<WorldEntryRecord[]> {
    return this.worldEntriesStore.listWorldEntries(worldId);
  }

  async getWorldRevision(worldId: string): Promise<string> {
    return this.worldEntriesStore.getWorldRevision(worldId);
  }

  async getWorldEntry(worldId: string, key: string): Promise<WorldEntryRecord | null> {
    return this.worldEntriesStore.getWorldEntry(worldId, key);
  }

  async putWorldEntry(options: {
    worldId: string;
    key: string;
    uid: string;
    fields: Record<string, string | number | boolean>;
    maxPerPlayer: number;
    maxEntries: number;
  }): Promise<{ ok: true; entry: WorldEntryRecord } | { ok: false; reason: 'conflict' | 'quota' | 'full' }> {
    return this.worldEntriesStore.putWorldEntry(options);
  }

  async deleteWorldEntry(worldId: string, key: string, uid: string): Promise<boolean> {
    return this.worldEntriesStore.deleteWorldEntry(worldId, key, uid);
  }

  async countWorldEntries(worldId: string, uid: string): Promise<number> {
    return this.worldEntriesStore.countWorldEntries(worldId, uid);
  }

  async listWorldsForUser(uid: string): Promise<string[]> {
    return this.worldEntriesStore.listWorldsForUser(uid);
  }

  async deleteWorldEntriesForUser(uid: string): Promise<number> {
    return this.worldEntriesStore.deleteWorldEntriesForUser(uid);
  }

  async addPlayerFeedback(slug: string, uid: string, text: string): Promise<PlayerFeedbackRecord> {
    return this.socialStore.addPlayerFeedback(slug, uid, text);
  }

  async listPlayerFeedback(slug: string, opts?: { limit?: number }): Promise<PlayerFeedbackRecord[]> {
    return this.socialStore.listPlayerFeedback(slug, opts);
  }

  async countPlayerFeedback(slug: string): Promise<number> {
    return this.socialStore.countPlayerFeedback(slug);
  }

  async raiseModerationFlag(input: RaiseModerationFlagInput): Promise<RaisedModerationFlag> {
    return this.moderationFlagStore.raiseModerationFlag(input);
  }

  async getModerationFlag(id: string): Promise<ModerationFlag | null> {
    return this.moderationFlagStore.getModerationFlag(id);
  }

  async listModerationFlags(opts?: { status?: 'open' | 'resolved'; limit?: number }): Promise<ModerationFlag[]> {
    return this.moderationFlagStore.listModerationFlags(opts);
  }

  async resolveModerationFlag(id: string, input: ResolveModerationFlagInput): Promise<ResolveModerationFlagResult> {
    return this.moderationFlagStore.resolveModerationFlag(id, input);
  }

  async reopenModerationFlag(id: string): Promise<void> {
    return this.moderationFlagStore.reopenModerationFlag(id);
  }

  async countModerationFlagsByUid(uid: string): Promise<number> {
    return this.moderationFlagStore.countModerationFlagsByUid(uid);
  }

  async deleteModerationFlagsByUid(uid: string): Promise<number> {
    return this.moderationFlagStore.deleteModerationFlagsByUid(uid);
  }

  async upsertGameAssessment(
    input: Omit<GameAssessment, 'id' | 'createdAt' | 'updatedAt' | 'gameVersion' | 'resolution'> & {
      createdAt?: string;
      gameVersion?: string | null;
    },
  ): Promise<GameAssessment> {
    return this.reviewStore.upsertGameAssessment(input);
  }

  async getGameAssessment(slug: string, reviewerUid: string): Promise<GameAssessment | null> {
    return this.reviewStore.getGameAssessment(slug, reviewerUid);
  }

  async setGameAssessmentResolution(
    slug: string,
    reviewerUid: string,
    resolution: AssessmentResolution | null,
    expectedUpdatedAt?: string,
  ): Promise<ResolutionWriteResult> {
    return this.reviewStore.setGameAssessmentResolution(slug, reviewerUid, resolution, expectedUpdatedAt);
  }

  async listGameAssessmentsBySlug(slug: string): Promise<GameAssessment[]> {
    return this.reviewStore.listGameAssessmentsBySlug(slug);
  }

  async listGameAssessmentsByReviewer(reviewerUid: string): Promise<GameAssessment[]> {
    return this.reviewStore.listGameAssessmentsByReviewer(reviewerUid);
  }

  async listGameAssessments(opts?: { limit?: number }): Promise<GameAssessment[]> {
    return this.reviewStore.listGameAssessments(opts);
  }

  async listGameAssessmentsBySource(source: AssessmentSource): Promise<GameAssessment[]> {
    return this.reviewStore.listGameAssessmentsBySource(source);
  }

  async countGameAssessmentsByUid(uid: string): Promise<number> {
    return this.reviewStore.countGameAssessmentsByUid(uid);
  }

  async deleteGameAssessmentsByUid(uid: string): Promise<number> {
    return this.reviewStore.deleteGameAssessmentsByUid(uid);
  }

  async listGameAssessmentHistory(slug: string, reviewerUid: string): Promise<GameAssessmentHistoryEntry[]> {
    return this.reviewStore.listGameAssessmentHistory(slug, reviewerUid);
  }

  async upsertReReviewRequests(
    requests: Array<Pick<ReReviewRequest, 'slug' | 'reviewerUid' | 'gameVersion' | 'reason' | 'createdBy'>>,
  ): Promise<ReReviewRequest[]> {
    return this.reviewStore.upsertReReviewRequests(requests);
  }

  async getReReviewRequest(slug: string, reviewerUid: string): Promise<ReReviewRequest | null> {
    return this.reviewStore.getReReviewRequest(slug, reviewerUid);
  }

  async listOpenReReviewRequestsForReviewer(reviewerUid: string): Promise<ReReviewRequest[]> {
    return this.reviewStore.listOpenReReviewRequestsForReviewer(reviewerUid);
  }

  async listReReviewRequests(opts?: { limit?: number }): Promise<ReReviewRequest[]> {
    return this.reviewStore.listReReviewRequests(opts);
  }

  async resolveReReviewRequest(slug: string, reviewerUid: string): Promise<ReReviewRequest | null> {
    return this.reviewStore.resolveReReviewRequest(slug, reviewerUid);
  }

  async getOpenReviewSweep(): Promise<ReviewSweep | null> {
    return this.reviewSweepStore.getOpenReviewSweep();
  }

  async getReviewSweep(id: string): Promise<ReviewSweep | null> {
    return this.reviewSweepStore.getReviewSweep(id);
  }

  async listReviewSweeps(opts?: { limit?: number }): Promise<ReviewSweep[]> {
    return this.reviewSweepStore.listReviewSweeps(opts);
  }

  async createReviewSweep(sweep: ReviewSweep): Promise<ReviewSweep> {
    return this.reviewSweepStore.createReviewSweep(sweep);
  }

  async updateReviewSweep(
    id: string,
    patch: Partial<Omit<ReviewSweep, 'id' | 'createdAt' | 'createdBy' | 'slugs' | 'source'>>,
  ): Promise<ReviewSweep | null> {
    return this.reviewSweepStore.updateReviewSweep(id, patch);
  }

  async putScorecard(slug: string, scorecard: Scorecard): Promise<void> {
    return this.reviewSweepStore.putScorecard(slug, scorecard);
  }

  async getScorecard(slug: string): Promise<Scorecard | null> {
    return this.reviewSweepStore.getScorecard(slug);
  }

  async listScorecards(opts?: { limit?: number }): Promise<Scorecard[]> {
    return this.reviewSweepStore.listScorecards(opts);
  }

  async getGameAutonomy(slug: string): Promise<string | null> {
    return this.contributionStore.getGameAutonomy(slug);
  }

  async purgeLegacyGameSuggestions(limit: number): Promise<number> {
    return this.contributionStore.purgeLegacyGameSuggestions(limit);
  }

  seedLegacyGameSuggestion(slug: string): void {
    this.contributionStore.seedLegacyGameSuggestion(slug);
  }

  async setGameAutonomy(slug: string, mode: string): Promise<void> {
    return this.contributionStore.setGameAutonomy(slug, mode);
  }

  async getGameDreamsOffAt(slug: string): Promise<string | null> {
    return this.contributionStore.getGameDreamsOffAt(slug);
  }

  async setGameDreamsOffAt(slug: string, at: string | null): Promise<void> {
    return this.contributionStore.setGameDreamsOffAt(slug, at);
  }

  async getGameDreamsWantedAt(slug: string): Promise<string | null> {
    return this.contributionStore.getGameDreamsWantedAt(slug);
  }

  async setGameDreamsWantedAt(slug: string, at: string | null): Promise<void> {
    return this.contributionStore.setGameDreamsWantedAt(slug, at);
  }

  async claimGameDreamsOffer(slug: string, at: string | null): Promise<boolean> {
    return this.contributionStore.claimGameDreamsOffer(slug, at);
  }

  async putSuggestion(record: SuggestionRecord): Promise<void> {
    return this.contributionStore.putSuggestion(record);
  }

  async getSuggestion(id: string): Promise<SuggestionRecord | null> {
    return this.contributionStore.getSuggestion(id);
  }

  async listSuggestions(opts?: {
    status?: SuggestionStatus[];
    ownerUid?: string;
    limit?: number;
  }): Promise<SuggestionRecord[]> {
    return this.contributionStore.listSuggestions(opts);
  }

  async putProposal(record: ProposalRecord): Promise<void> {
    return this.contributionStore.putProposal(record);
  }

  async getProposal(id: string): Promise<ProposalRecord | null> {
    return this.contributionStore.getProposal(id);
  }

  async listProposals(opts?: {
    proposerUid?: string;
    targetOwnerUid?: string | null;
    targetSlug?: string;
    state?: ProposalState[];
    limit?: number;
  }): Promise<ProposalRecord[]> {
    return this.contributionStore.listProposals(opts);
  }

  async getContributionSettings(slug: string): Promise<GameContributionSettings | null> {
    return this.contributionStore.getContributionSettings(slug);
  }

  async putContributionSettings(record: GameContributionSettings): Promise<void> {
    return this.contributionStore.putContributionSettings(record);
  }

  async isContributorBlocked(ownerUid: string, blockedUid: string): Promise<boolean> {
    return this.contributionStore.isContributorBlocked(ownerUid, blockedUid);
  }

  async blockContributor(record: ContributorBlockRecord): Promise<void> {
    return this.contributionStore.blockContributor(record);
  }

  async unblockContributor(ownerUid: string, blockedUid: string): Promise<void> {
    return this.contributionStore.unblockContributor(ownerUid, blockedUid);
  }

  async listContributorBlocks(ownerUid: string): Promise<ContributorBlockRecord[]> {
    return this.contributionStore.listContributorBlocks(ownerUid);
  }

  async listGameSlugs(): Promise<string[]> {
    return [
      ...new Set([
        ...this.socialStore.votes.keys(),
        ...this.socialStore.follows.keys(),
        ...this.socialStore.playerFeedback.keys(),
        ...this.reviewSweepStore.scorecards.keys(),
        ...this.contributionStore.suggestions.keys(),
      ]),
    ].sort();
  }

  async deletePlayerFeedbackByUid(uid: string): Promise<number> {
    return this.socialStore.deletePlayerFeedbackByUid(uid);
  }

  async countPlayerFeedbackByUid(uid: string): Promise<number> {
    return this.socialStore.countPlayerFeedbackByUid(uid);
  }

  async createAccessToken(record: AccessTokenRecord): Promise<void> {
    return this.accessTokensStore.createAccessToken(record);
  }

  async getAccessToken(tokenId: string): Promise<AccessTokenRecord | null> {
    return this.accessTokensStore.getAccessToken(tokenId);
  }

  async listAccessTokens(uid: string): Promise<AccessTokenRecord[]> {
    return this.accessTokensStore.listAccessTokens(uid);
  }

  async deleteAccessToken(tokenId: string): Promise<boolean> {
    return this.accessTokensStore.deleteAccessToken(tokenId);
  }

  async touchAccessToken(tokenId: string, at: string): Promise<void> {
    return this.accessTokensStore.touchAccessToken(tokenId, at);
  }

  async getGameAgentKey(slug: string): Promise<GameAgentKeyRecord | null> {
    return this.gameAdmissionStore.getGameAgentKey(slug);
  }

  async ensureGameAgentKey(slug: string, ownerUid: string, at: string): Promise<GameAgentKeyRecord | null> {
    return this.gameAdmissionStore.ensureGameAgentKey(slug, ownerUid, at);
  }

  async rotateGameAgentKey(slug: string, ownerUid: string, at: string): Promise<GameAgentKeyRecord | null> {
    return this.gameAdmissionStore.rotateGameAgentKey(slug, ownerUid, at);
  }

  async beginAgentOpenRound(slug: string, at: string): Promise<boolean> {
    return this.gameAdmissionStore.beginAgentOpenRound(slug, at);
  }

  async finishAgentOpenRound(slug: string, at: string): Promise<void> {
    return this.gameAdmissionStore.finishAgentOpenRound(slug, at);
  }

  async getCreatorAgentKey(ownerUid: string): Promise<CreatorAgentKeyRecord | null> {
    return this.agentKeysStore.getCreatorAgentKey(ownerUid);
  }

  async ensureCreatorAgentKey(ownerUid: string, at: string): Promise<CreatorAgentKeyRecord> {
    return this.agentKeysStore.ensureCreatorAgentKey(ownerUid, at);
  }

  async reactivateCreatorAgentKey(ownerUid: string, at: string): Promise<CreatorAgentKeyRecord> {
    return this.agentKeysStore.reactivateCreatorAgentKey(ownerUid, at);
  }

  async rotateCreatorAgentKey(ownerUid: string, at: string): Promise<CreatorAgentKeyRecord | null> {
    return this.agentKeysStore.rotateCreatorAgentKey(ownerUid, at);
  }

  async touchCreatorAgentKey(ownerUid: string, at: string): Promise<CreatorAgentKeyRecord | null> {
    return this.agentKeysStore.touchCreatorAgentKey(ownerUid, at);
  }

  async revokeCreatorAgentKey(ownerUid: string, at: string): Promise<CreatorAgentKeyRecord | null> {
    return this.agentKeysStore.revokeCreatorAgentKey(ownerUid, at);
  }

  waitlistEntries = () => Array.from(this.accessStore.waitlist.values());
  getCliChat = (uid: string, conversationId?: string) => this.cliChatStore.getCliChat(uid, conversationId);
  putCliChat = (uid: string, record: CliChatRecord) => this.cliChatStore.putCliChat(uid, record);
}
