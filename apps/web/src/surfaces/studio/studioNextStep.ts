import type { StudioManageTab, StudioTab } from '../../core/router.js';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { newestBuildIsCurrentRound } from '../../buildLive.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';

export type StudioWaitingOn = 'you' | 'agent' | 'platform' | 'owner' | 'nobody';
export type StudioNextAction =
  | 'claim_handle'
  | 'submit'
  | 'ask_owner'
  | 'fix'
  | 'reply'
  | 'connect_agent'
  | 'describe'
  | 'watch_build'
  | 'open_players';

// What is happening, who moves next, and one thing to do.
export type StudioNextStep = {
  id:
    | 'handle'
    | 'publishing'
    | 'full_gate'
    | 'preview_gate'
    | 'final_check'
    | 'agent_asks'
    | 'connect_agent'
    | 'agent_quiet'
    | 'fix'
    | 'submit'
    | 'owner_submits'
    | 'building'
    | 'published'
    | 'empty';
  waitingOn: StudioWaitingOn;
  action: StudioNextAction | null;
};

export function deriveStudioNextStep(
  snapshot: StudioPublishSnapshot,
  status: SubmissionStatus | null,
  isOwner: boolean,
): StudioNextStep {
  if (snapshot.kind === 'handle_required') return { id: 'handle', waitingOn: 'you', action: 'claim_handle' };
  if (snapshot.kind === 'publishing') return { id: 'publishing', waitingOn: 'platform', action: null };
  if (snapshot.kind === 'full_gate_running') {
    return { id: 'full_gate', waitingOn: 'platform', action: 'watch_build' };
  }
  if (snapshot.kind === 'awaiting_operator') return { id: 'final_check', waitingOn: 'platform', action: null };

  if (status?.stall === 'awaiting_input') return { id: 'agent_asks', waitingOn: 'you', action: 'reply' };
  // An agent that delivered and left is done, not quiet.
  const checking =
    Boolean(status?.gateProgress) ||
    (status?.stall !== 'gate_not_started' &&
      status?.recentBuilds?.[0]?.verdict === 'pending' &&
      newestBuildIsCurrentRound(status.recentBuilds, status));
  if (checking && !status?.canSeal) {
    return { id: 'preview_gate', waitingOn: 'platform', action: 'watch_build' };
  }
  if (snapshot.selfAgentState === 'unconnected') {
    return { id: 'connect_agent', waitingOn: 'you', action: 'connect_agent' };
  }
  const red = snapshot.kind === 'needs_changes' || status?.status === 'needs_changes';
  if (red) return { id: 'fix', waitingOn: 'you', action: 'fix' };
  if (status?.canSeal) {
    return isOwner
      ? { id: 'submit', waitingOn: 'you', action: 'submit' }
      : { id: 'owner_submits', waitingOn: 'owner', action: 'ask_owner' };
  }
  if (snapshot.selfAgentState === 'quiet' || snapshot.selfAgentState === 'ended') {
    return { id: 'agent_quiet', waitingOn: 'you', action: 'watch_build' };
  }
  if (snapshot.kind === 'building' || snapshot.kind === 'live_and_draft') {
    return { id: 'building', waitingOn: 'agent', action: 'watch_build' };
  }
  if (snapshot.kind === 'published') return { id: 'published', waitingOn: 'nobody', action: 'open_players' };
  return { id: 'empty', waitingOn: 'you', action: 'describe' };
}

export type StudioStatusAction = Exclude<StudioNextAction, 'ask_owner'>;

export function createStatusActionHandler(deps: {
  submit: (() => void) | null;
  askForFix: () => void;
  openTab: (tab: StudioTab, pane?: StudioManageTab) => void;
}): (action: StudioStatusAction) => void {
  return (action) => {
    if (action === 'claim_handle') return openAccountSettings('profile');
    if (action === 'submit' && deps.submit) return deps.submit();
    if (action === 'open_players') return deps.openTab('details', 'stats');
    if (action === 'connect_agent') return deps.openTab('details', 'cli');
    if (action === 'fix') deps.askForFix();
    deps.openTab('thread');
  };
}
