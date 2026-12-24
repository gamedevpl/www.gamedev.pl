import type { StudioMode } from '@gamedevpl/contract';
import { formatBuildTag } from '../../buildBarModel.js';
import { isBuildLive, newestBuildIsCurrentRound } from '../../buildLive.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { canClaimPublishHandle } from './studio-header-permissions.js';

export type StudioPublishStateKind =
  | 'publishing'
  | 'awaiting_operator'
  | 'full_gate_running'
  | 'preview_green'
  | 'live_and_draft'
  | 'published'
  | 'needs_changes'
  | 'building'
  | 'empty';

export type StudioSubmitTarget = 'preview' | 'editor' | 'code';

export type SelfAgentVisualState = 'none' | 'unconnected' | 'working' | 'quiet' | 'ended' | 'connected_gate_red';

export type AbandonVariant = 'none' | 'abandon_keep_live' | 'trash_game' | 'abandon_unslugged';

export interface StudioPublishSnapshot {
  kind: StudioPublishStateKind;
  tone: 'live' | 'preview' | 'pending' | 'warning' | 'error';
  liveTag: string | null;
  draftTag: string | null;
  catalogLive: boolean;
  // Publishing needs a creator name first; nothing else does.
  needsHandle: boolean;
  canPlayPublic: boolean;
  canSubmitPreview: boolean;
  submitTarget: StudioSubmitTarget;
  selfAgentState: SelfAgentVisualState;
  canSwitchSelfToPlatform: boolean;
  abandonVariant: AbandonVariant;
}

export function deriveStudioPublishSnapshot({
  game,
  status,
  userHandle,
  mode,
}: {
  game: StudioShelfGame;
  status: SubmissionStatus | null;
  userHandle?: string | null;
  mode: StudioMode;
}): StudioPublishSnapshot {
  const catalogLive = isStudioGameShelfLive(game);
  const liveTag = formatBuildTag(game.publishedVersion);
  const latestBuild = status?.recentBuilds?.[0];
  const draftTag = formatBuildTag(latestBuild?.version ?? null);
  const isOwner = game.viewerRole !== 'editor';
  const live = Boolean(status && isBuildLive(status));
  const needsHandle = canClaimPublishHandle(game, userHandle);
  // Editors see the same state; only the owner can act on it.
  const previewReady = Boolean(status?.canSeal);
  const canSubmitPreview = isOwner && previewReady && !needsHandle;
  // Once a new round is moving, the old failure is being fixed.
  const movedOn = live && status != null && !newestBuildIsCurrentRound(status.recentBuilds ?? [], status);
  const isGateRed =
    status?.status === 'needs_changes' ||
    status?.failure?.reason === 'gate_red' ||
    (latestBuild?.verdict === 'red' && !movedOn);
  const isFullGateRunning = Boolean(
    status?.gateProgress &&
    (status.gateProgress.lane === 'publish' || (latestBuild?.mode === 'publish' && latestBuild.verdict === 'pending')),
  );
  const isAwaitingOperator =
    status?.status === 'in_review' && !status.canSeal && !status.gateProgress && latestBuild?.mode !== 'preview';

  let kind: StudioPublishStateKind = 'empty';
  let tone: StudioPublishSnapshot['tone'] = 'pending';

  if (status?.status === 'publishing' || game.lastKnownStatus === 'publishing') {
    kind = 'publishing';
    tone = 'pending';
  } else if (isFullGateRunning) {
    kind = 'full_gate_running';
    tone = 'pending';
  } else if (isAwaitingOperator) {
    kind = 'awaiting_operator';
    tone = 'preview';
  } else if (previewReady && !catalogLive) {
    kind = 'preview_green';
    tone = 'preview';
  } else if (catalogLive && (live || previewReady || status?.status === 'needs_changes')) {
    kind = 'live_and_draft';
    tone = status?.status === 'needs_changes' ? 'warning' : 'live';
  } else if (catalogLive) {
    kind = 'published';
    tone = 'live';
  } else if (isGateRed) {
    kind = 'needs_changes';
    tone = 'error';
  } else if (live || game.lastKnownStatus === 'building' || game.lastKnownStatus === 'queued') {
    kind = 'building';
    tone = 'pending';
  }

  const submitTarget: StudioSubmitTarget = mode === 'code' ? 'code' : mode === 'edit' ? 'editor' : 'preview';

  let selfAgentState: SelfAgentVisualState = 'none';
  if (status?.builder === 'self') {
    const quiet = status.stall === 'quiet';
    const ended = status.stall === 'ended' || Boolean(status.agentEndedAt);
    const connected = Boolean(status.lastAgentSignalAt || status.events?.length || latestBuild);
    if (isGateRed && connected) selfAgentState = 'connected_gate_red';
    else if (quiet) selfAgentState = 'quiet';
    else if (ended) selfAgentState = 'ended';
    else if (!connected) selfAgentState = 'unconnected';
    else selfAgentState = 'working';
  }

  // Quiet or ended self-agent may switch even on red gate.
  const canSwitchSelfToPlatform = Boolean(
    status?.builder === 'self' &&
    (status.stall === 'quiet' || status.stall === 'ended' || Boolean(status.agentEndedAt)),
  );

  let abandonVariant: AbandonVariant = 'none';
  if (isOwner && game.lastKnownStatus !== 'abandoned') {
    if (catalogLive && live) abandonVariant = 'abandon_keep_live';
    else if (!catalogLive && game.slug) abandonVariant = 'trash_game';
    else if (!catalogLive && !game.slug) abandonVariant = 'abandon_unslugged';
  }

  return {
    kind,
    tone,
    liveTag,
    draftTag,
    catalogLive,
    needsHandle,
    canPlayPublic: catalogLive,
    canSubmitPreview,
    submitTarget,
    selfAgentState,
    canSwitchSelfToPlatform,
    abandonVariant,
  };
}
