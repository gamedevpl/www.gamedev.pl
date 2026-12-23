import type { MutableRefObject, ReactNode } from 'react';
import type { EditorContentPush, EditorControllerState } from '../../editorBridge.js';
import type { StageCheck } from '../../stageCheckVerdict.js';
import type { StageSource } from '../../useStageSource.js';

export type StagePosture = 'watch' | 'play';

// Crashed and drew-nothing get a sentence under the stage.
export type StageStatus =
  { kind: 'empty' } | { kind: 'ready' } | { kind: 'crashed'; message: string } | { kind: 'drew-nothing' };

export type StudioStageProps = {
  token: string;
  title: string;
  slug?: string;
  editable?: boolean;
  journalEnabled?: boolean;
  // Published games route notes as an improvement, not feedback.
  published: boolean;
  source: StageSource;
  posture: StagePosture;
  telemetryEnabled?: boolean;
  onPostureChange: (posture: StagePosture) => void;
  // True while another surface covers the stage.
  covered: boolean;
  // Keeps editor bridge active beside watch-posture stage in Edit/Code.
  editing?: boolean;
  // True when hidden in Manage mode: keeps iframe mounted but paused.
  stageHidden?: boolean;
  // Optional cover thumbnail shown while loading or switching games.
  coverUrl?: string | null;
  // True when an assembling build card already owns the empty stage.
  assembling?: boolean;
  // Build shows the big Play button; Edit keeps the game in view.
  playOverlay?: boolean;
  // Creator-facing number of a version, and the version tools beside it.
  numberOf?: (version: string | null) => number | null;
  versionTools?: ReactNode;
  // Something new enough to be asked "does it stay?".
  askToKeep?: boolean;
  onKeep?: (version: string | null) => void;
  // Play ended and the question is showing.
  onReviewingChange?: (reviewing: boolean) => void;
  onNoteSent?: () => void;
  onStatusChange?: (status: StageStatus) => void;
  onFixIt?: (message: string) => void;
  // A newer staged build waits until play stops.
  onNewerStageWaiting?: (waiting: boolean) => void;
  // An improvement opened a new job; the thread moves onto it.
  onImproved?: (token: string) => void;
  // Filled with the editor bridge's live push, for Code.
  editorPushRef?: MutableRefObject<EditorContentPush | null>;
  onEditorControllerChange?: (controller: EditorControllerState | null) => void;
  // Relayed iframe activity, for mobile chrome auto-hide.
  onPlayActivity?: () => void;
  versionsSlot?: ReactNode;
  deliveryInGate?: boolean;
  newerStageWaiting?: boolean;
  // Gate verdict for the build actually on screen.
  checkVerdict?: (version?: string | null) => StageCheck;
  // The version on screen; it can trail `source.origin`.
  onShownVersionChange?: (version: string | null) => void;
};
