import { type ManagedAgentVendorName, type ManagedBuilderMode } from '@gamedevpl/contract';
import type { RoundPointsLimits } from './points.js';

/**
 * The creation circuit-breaker, stored rather than deployed.
 *
 * Per-user quotas bound what one creator costs; nothing bounded what *everyone*
 * costs, so total spend was bounded only by the invite count. These two fields are
 * the ceiling and the off switch.
 *
 * They live in Firestore instead of in the environment because an env change means a
 * new Cloud Run revision, and a redeploy mid-incident drops every party room in
 * flight — a breaker you cannot pull without breaking something else is not a
 * breaker. Readers cache with a short TTL, so a flip takes effect within about a
 * minute on every instance and costs a document read a minute in between.
 */
export interface CreationLimits extends RoundPointsLimits {
  /** Refuse new game creation entirely, with a message that says so honestly. */
  paused: boolean;
  /**
   * Ceiling on submissions accepted per UTC day across every account. `null` means
   * no stored ceiling, in which case the reader's own default applies — "unset"
   * must never read as "unlimited".
   */
  globalDailySubmissionCap: number | null;
  /** Refuse the real-time editing lanes (assist + code) outright. Play is untouched. */
  editingPaused: boolean;
  /**
   * Ceiling on paid editing model calls per UTC day, everyone together — the
   * "worst day costs a known number" breaker the editing lanes require before any
   * flag goes on. Same null semantics as the submission cap.
   */
  globalDailyEditCap: number | null;
  // Refuse the studio mini chat agent outright; feedback/improve still work normally.
  chatPaused?: boolean;
  // Load-shedding rungs, read by load-shedding.ts. Null keeps every visit.
  telemetrySampleRate?: number | null;
  // Refuse new party rooms honestly; play and running rooms are untouched.
  partyPaused?: boolean;
  // Withhold preview video, the largest object we hand out. Play is untouched.
  videoPaused?: boolean;
  // Serve every image at its smallest baked width; the catalog looks worse.
  mediaLean?: boolean;
  // The last rung: close the site to visitors, like the beta.
  anonymousPaused?: boolean;
  // Own daily ceiling on chat-agent calls, separate from the edit cap.
  globalDailyChatCap?: number | null;
  // Refuse the tab-complete ghost-text lane outright (TA-*); Play/editing untouched.
  tabCompletePaused?: boolean;
  // Refuse semantic search; the client keeps its own local match.
  searchPaused?: boolean;
  // Refuse to start new gate builds; delivered sources are kept, not lost.
  gatePaused?: boolean;
  // The budget brake closed these lanes, but not to prepaid rounds.
  managedSparesPaid?: boolean;
  gateSparesPaid?: boolean;
  // Daily gate builds, everyone together. Each is a 30-minute E2_HIGHCPU_8 run.
  globalDailyGateRunCap?: number | null;
  // Daily query embeddings, everyone together — anonymous traffic's only ceiling.
  globalDailySearchEmbeddingCap?: number | null;
  // Shared daily token ceiling for ghost-text completion, everyone together.
  globalDailyTabCompleteTokenCap?: number | null;
  // Refuse the site mascot's server model; the page falls back or rests.
  assistantPaused?: boolean;
  // Shared daily token ceiling for the site mascot, everyone together.
  globalDailyAssistantTokenCap?: number | null;
  // Daily CreatorQA tile requests, everyone together. Zero turns the route off.
  globalDailyOptionImageCap?: number | null;
  // Daily tile requests one creator may spend; null uses the floor.
  dailyOptionImageUserCap?: number | null;
  // Switches the `platform` option; `auto` defers to whether a backend exists.
  managedBuilderMode?: ManagedBuilderMode;
  // Alerts the brake acted on, bounded; any of them again pauses nothing.
  handledBrakeIncidents?: string[];
  // Runtime override; unset defers to MANAGED_AGENT_VENDOR, the env-var default.
  managedAgentVendorOverride?: ManagedAgentVendorName | null;
  // Shared daily ceiling on platform rounds started. `null` = no cap.
  managedDailyCap: number | null;
  managedDailyUserCap: number | null;
  // Round 0's kill switch; no env var exists for it.
  seedingMode?: 'auto' | 'off';
  // Daily seed pipelines, everyone together. Each is the priciest call we make.
  globalDailySeedCap?: number | null;
  // Refuse the post-gate concept-frame job outright (NP-1v dreams).
  dreamsPaused?: boolean;
  // Daily concept frames, everyone together. `null` = deployed default.
  globalDailyDreamCap?: number | null;
  // Runtime override; unset defers to SEED_PROVIDER. Free-form: providers self-register.
  seedProviderOverride?: string | null;
  // Native app play lanes, per platform; a pause only narrows the build.
  appPlayPublishedIosPaused?: boolean;
  appPlayDraftsIosPaused?: boolean;
  appPlayPublishedAndroidPaused?: boolean;
  appPlayDraftsAndroidPaused?: boolean;
  /** Who last changed this and when, so a leftover pause is legible as a leftover. */
  updatedAt?: string;
  updatedBy?: string;
}

export interface PublicPlayConfig {
  slugs: string[];
  updatedAt?: string;
  updatedBy?: string;
}

// Never derive this from isPlatformAuthor — true for erased accounts too.
export interface FeaturedPoolConfig {
  slugs: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface UsageCounters {
  submissions: number;
  previews: number;
  mocks: number;
  refines: number;
  feedback: number;
  playerFeedback: number;
  /** Creator-requested improvements on already-published games (studio control panel). */
  improvements: number;
  /** Natural-language tuning requests in the editor (one Vertex call each). */
  assists: number;
  // Studio mini chat agent turns (chat-agent.ts), one per model call.
  chats: number;
  // Platform rounds this creator started today.
  managedBuilds: number;
  // Ghost-text completion calls today (TA-01), one per model call.
  tabCompletes: number;
  // Prompts sent to the site mascot's server model today.
  assistantPrompts?: number;
  // Semantic catalog searches today, one per paid query embedding. Signed-in only.
  searchQueries: number;
  // World entries written today; each moderates its text fields.
  worldWrites: number;
  // CreatorQA tile requests today; each bills up to eight calls.
  optionImages: number;
}
