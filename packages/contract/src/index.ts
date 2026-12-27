// Types, constants, and schemas shared across workspaces — no I/O.
export type { HistoryVersion, VersionHistoryPage, HistorySourceFile, VersionHistoryTree } from './version-history.js';
export { AGENT_CHANNEL_ROUTES, type AgentChannelRouteKey, type AgentChannelRoutePath } from './agent-channel-routes.js';
export { AGENT_PLAY_BRIDGE } from './agent-play-bridge.js';
export { ASSESSMENT_CHECKLIST_KEYS, type AssessmentChecklistKey } from './assessment-checklist.js';
export { ASSIST_LANES, type AssistLane } from './assist-lane.js';
export { AUTONOMY_MODES, type AutonomyMode } from './autonomy-mode.js';
export { AVATAR_MODES, type AvatarMode } from './avatar-mode.js';
export { BUILD_EVENT_KINDS, BUILD_STEPS, type BuildEventKind, type BuildStep } from './build-event.js';
export { BUILDER_UNAVAILABLE_REASONS, type BuilderUnavailableReason } from './builder-availability.js';
export { BUILDERS, isBuilderKind, type BuilderKind } from './builder-kind.js';
export { CATALOG_PUBLISHED_STATUS, isListedEntry, isPublishedEntry } from './catalog-entry.js';
export { parseCatalogLinks, type CatalogLinks } from './catalog-links.js';
export type {
  CatalogEntry,
  CatalogEditor,
  CatalogMedia,
  CatalogMultiplayer,
  CatalogSaves,
  CatalogScreenshot,
  CatalogSensing,
  CatalogWorld,
} from './catalog-entry.js';
export {
  CATALOG_ORIENTATIONS,
  CATALOG_TOUCH_VALUES,
  type CatalogOrientation,
  type CatalogTouch,
} from './catalog-vocab.js';
export { CHAT_AGENT_SCOPES, type ChatAgentScope } from './chat-agent-scope.js';
export {
  BETA_INVITE_STATUSES,
  CONTRIBUTION_MODES,
  VOTE_VALUES,
  WAITLIST_STATUSES,
  type BetaInviteStatus,
  type ContributionMode,
  type VoteValue,
  type WaitlistStatus,
} from './community-vocab.js';
export { CONNECT_CLIENTS, type ConnectClient, type InstallSnippets } from './connect-client.js';
export { DECLINE_REASONS, type DeclineReason } from './decline-reason.js';
export { DELIVERY_MODES, type DeliveryMode } from './delivery-mode.js';
export * from './delivery-paths.js';
export { DISMISS_REASONS, type DismissReason } from './dismiss-reason.js';
export { DECODED_LENGTH_HEADER, DRAFT_PLAY_HEADER, DRAFT_PLAY_OPEN_PREFIX } from './play-headers.js';
export * from './game-health.js';
export type { GamePublisherIdentity } from './game-publisher.js';
export type { GameProject } from './game-project.js';
export {
  MAX_AGENT_SHOT_BYTES,
  MAX_GAME_SAVE_BYTES,
  MAX_MULTIPLAYER_SLOTS,
  MAX_SHOT_BYTES,
  MAX_TITLE_LENGTH,
} from './game-limits.js';
export {
  GATE_PROGRESS_LANES,
  GATE_PROGRESS_STAGES,
  type GateProgress,
  type GateProgressLane,
  type GateProgressStage,
} from './gate-progress.js';
export { deriveGateStatusString, derivePreviewGateStatus, GATE_STATUS_VALUES, type GateStatus } from './gate-status.js';
export { JOB_STALL_VALUES, JOB_STATES, type JobStall, type JobState } from './job-state.js';
export { LOCALES, type Locale } from './locale.js';
export { MANAGED_AGENT_VENDORS, type ManagedAgentVendorName } from './managed-agent-vendor.js';
export { MANAGED_BUILDER_MODES, type ManagedBuilderMode } from './managed-builder-mode.js';
export { INPUT_KEYS, MP_PROTOCOL_VERSION, ROOM_PHASES, type InputKey, type RoomPhase } from './mp-protocol.js';
export { PREFLIGHT_KINDS, type PreflightKind } from './preflight-kind.js';
export { PROPERTY_TYPES, type PropertyType } from './property-type.js';
export { PROPOSAL_PUBLIC_STATES, type ProposalPublicState } from './proposal-public-state.js';
export { RECOMMEND_REASONS, type RecommendReason } from './recommend-reason.js';
export {
  ASSESSMENT_CHECKLIST_MARKS,
  ASSESSMENT_INPUT_METHODS,
  ASSESSMENT_NOTE_ORIGINS,
  ASSESSMENT_PLATFORMS,
  ASSESSMENT_RESOLUTION_STATUSES,
  ASSESSMENT_SOURCES,
  ASSESSMENT_VERDICTS,
  RE_REVIEW_REQUEST_STATUSES,
  REVIEW_SWEEP_SOURCES,
  REVIEW_SWEEP_STATUSES,
  type AssessmentChecklistMark,
  type AssessmentInputMethod,
  type AssessmentNoteOrigin,
  type AssessmentPlatform,
  type AssessmentResolutionStatus,
  type AssessmentSource,
  type AssessmentVerdict,
  type ReReviewRequestStatus,
  type ReviewSweepSource,
  type ReviewSweepStatus,
} from './review-vocab.js';
export {
  MODERATION_FLAG_ACTIONS,
  MODERATION_FLAG_REASONS,
  MODERATION_FLAG_SOURCES,
  MODERATION_FLAG_STATUSES,
  isModerationFlagReason,
  type ModerationFlagAction,
  type ModerationFlagReason,
  type ModerationFlagSource,
  type ModerationFlagStatus,
} from './moderation-vocab.js';
export { SOCKET_STATUSES, type SocketStatus } from './socket-status.js';
export type { CreatorQuota, DailyAllowance } from './creator-quota.js';
export { DEFAULT_MAX_SOCKETS_PER_IP, MAX_SOCKET_FRAME_BYTES, MAX_SOCKET_FRAMES_PER_SECOND } from './socket-limits.js';
export { createFrameLimiter, type FrameLimiter } from './frame-limiter.js';
export type {
  BuildEvent,
  BuildMediaItem,
  BuildPlayableItem,
  BuildPlayableOrigin,
  BuildProgress,
  ChecklistItem,
  CreatorRevision,
  MySubmission,
  MySubmissionsPage,
  PlatformBuilderAvailability,
  PriorRoundEntry,
  PriorRoundHistory,
  RecentBuild,
  StoredBuildEvent,
  StoredCreatorRevision,
  SubmissionPublishedResponse,
  CreatorProposal,
  CreatorProposalOption,
  SubmissionStatusResponse,
  SubmissionStatusResponseBase,
} from './submission-status.js';
export {
  SUBMISSION_IN_FLIGHT_STATES,
  SUBMISSION_STATES,
  isSubmissionInFlight,
  type SubmissionState,
} from './submission-state.js';
export type {
  StudioBuildsResponse,
  StudioGame,
  StudioGamesResponse,
  StudioHealthResponse,
  StudioScorecard,
  StudioScorecardsResponse,
} from './studio-status.js';
export type { StudioShelfGlance } from './studio-shelf-glance.js';
export { TREND_GRAINS, type TrendGrain } from './trend-grain.js';
export * from './visit-vocab-contract.js';
export { MAX_WORLD_ENTRY_BYTES, MAX_WORLD_FIELDS, MAX_WORLD_KEY_LENGTH } from './world-limits.js';
export { ZONE_LINK_STEPS, type ZoneLinkStep } from './zone-link-step.js';
export {
  MAX_PLAYERS_PER_ZONE,
  MAX_STATE_BYTES,
  RESERVED_EVENT_KINDS,
  TICK_HZ_VALUES,
  type TickHz,
  type ZoneEvent,
} from './zone-contract.js';
export { ZONE_PROTOCOL_VERSION } from './zone-protocol.js';
export { isCliAction, type CliAction, type CliSessionContext } from './cli-assistant.js';
export type { LocalActivity } from './local-activity.js';
export * from './editor-kit.js';
export * from './editor-validate.js';
export { validateLayerReachable } from './editor-validate-reach.js';
export { embedGameHtml } from './game-embed.js';
export { GAME_PREVIEW_CSP, GAME_PREVIEW_CSP_HEADER, SHELL_FRAME_SRC, withGamePreviewCsp } from './game-preview-csp.js';
export * from './game-landing.js';
export * from './game-link.js';
export * from './store-releases.js';
export * from './landing-stats.js';
export * from './play-journal.js';
export { PLAY_JOURNAL_RECORDER } from './play-journal-recorder.js';
export { gameTypeScriptEntry, type HotGameDeclaration } from './hot-game-entry.js';

export { CODING_AGENT_PLUGIN_TARGETS } from './coding-agent-plugins.js';
export { previewMediaType, type CodeAsset } from './asset-preview.js';
export * from './step-up.js';
export {
  CREATOR_STOP_REASON,
  ROUND_STOP_REFUSALS,
  type RoundStopBudget,
  type RoundStopRefusal,
  type RoundStopRefusalResponse,
  type RoundStopResponse,
} from './round-stop.js';
