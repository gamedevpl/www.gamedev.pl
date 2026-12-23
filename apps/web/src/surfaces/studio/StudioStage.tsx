import { useStageFeedback } from './useStageFeedback.js';
import { useStudioJournalRecorder, useJournalAttachment } from './studioPlayJournalHooks.js';
import { JournalAttachmentControl } from './StudioPlayJournal.js';
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthModal } from '../../AuthModal.js';
import { GameFrame } from '../../GameFrame.js';
import { useGameAuthBridge } from '../../gameAuth.js';
import {
  useCreatorPlaytest,
  useGamePlayer,
  useGameTelemetry,
  postGameHostMessage,
  requestStateSnapshot,
  requestStateRestore,
} from '../../gamePlayer.js';
import { useEditorDraftBridge, type EditorContentPush, type EditorControllerState } from '../../editorBridge.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { StageOrigin, StageSource } from '../../useStageSource.js';
import './status-feedback.css';
import './studio-stage.css';
import type { StageCheck } from '../../stageCheckVerdict.js';
import { StageFrameBox } from './StageFrameBox.js';
import { StudioStageStatusbar } from './StudioStageStatusbar.js';
import { StudioStageLoadingCover, StudioStageVersionReadyPill } from './StudioStageOverlays.js';
import { useStageLifecycleOverlays } from './useStageLifecycleOverlays.js';
import { noteStudioInteraction } from './studioStatusStore.js';
import { watchSwap } from './swapWatch.js';

// Always-mounted stage running the game beneath Build and Edit surfaces.

export type StagePosture = 'watch' | 'play';

// What the stage is showing; crashed/drew-nothing are surfaced by the ribbon.
export type StageStatus =
  { kind: 'empty' } | { kind: 'ready' } | { kind: 'crashed'; message: string } | { kind: 'drew-nothing' };

/** Cheap battery honesty for a tab left open overnight. */
const IDLE_THROTTLE_MS = 10 * 60 * 1000;
// Idle window before a held swap auto-applies.
const INPUT_IDLE_MS = 400;
// Spaced retries for a frame whose harness hasn't mounted yet.
const STATE_RESTORE_RETRY_DELAYS_MS = [150, 350, 600];

export type StudioStageProps = {
  token: string;
  title: string;
  slug?: string;
  editable?: boolean;
  journalEnabled?: boolean;
  /** This job is a published catalog game — routes notes as an improvement, not feedback. */
  published: boolean;
  source: StageSource;
  posture: StagePosture;
  telemetryEnabled?: boolean;
  onPostureChange: (posture: StagePosture) => void;
  /** True whenever a surface (rail/details/edit/shelf) covers the stage. */
  covered: boolean;
  // Keeps editor bridge active beside watch-posture stage in Edit/Code.
  editing?: boolean;
  // True when hidden in Manage mode: keeps iframe mounted but paused.
  stageHidden?: boolean;
  // Optional cover thumbnail shown while loading or switching games.
  coverUrl?: string | null;
  // True when an assembling build card already owns the empty stage.
  assembling?: boolean;
  isStageMaximized?: boolean;
  onToggleStageMaximized?: () => void;
  onStatusChange?: (status: StageStatus) => void;
  onFixIt?: (message: string) => void;
  /** A staged swap is being held for the ribbon's "newer stage waiting" exception. */
  onNewerStageWaiting?: (waiting: boolean) => void;
  /** A published-game improvement opened a new job; the parent moves the thread onto it. */
  onImproved?: (token: string) => void;
  /** Filled in with the editor bridge's live-push function, for the Code surface (§E tier 1). */
  editorPushRef?: MutableRefObject<EditorContentPush | null>;
  onEditorControllerChange?: (controller: EditorControllerState | null) => void;
  // Relayed iframe activity, for mobile chrome auto-hide.
  onPlayActivity?: () => void;
  publishedAt?: string;
  versionsSlot?: ReactNode;
  deliveryInGate?: boolean;
  newerStageWaiting?: boolean;
  /** Gate verdict for a version; resolved against the build actually on screen. */
  checkVerdict?: (version?: string | null) => StageCheck;
  /** The version actually on screen, which can trail `source.origin`. */
  onShownVersionChange?: (version: string | null) => void;
};

export function StudioStage({
  token,
  title,
  slug,
  editable,
  journalEnabled = false,
  published,
  source,
  posture,
  telemetryEnabled = true,
  onPostureChange,
  covered,
  editing = false,
  stageHidden = false,
  coverUrl,
  assembling = false,
  isStageMaximized = false,
  onToggleStageMaximized,
  onStatusChange,
  onFixIt,
  onNewerStageWaiting,
  onImproved,
  editorPushRef,
  onEditorControllerChange,
  onPlayActivity,
  publishedAt,
  versionsSlot,
  deliveryInGate,
  newerStageWaiting,
  checkVerdict,
  onShownVersionChange,
}: StudioStageProps) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // Track the displayed document separately from pending stage updates.
  const [shownHtml, setShownHtml] = useState<string | null>(source.rawHtml);
  // Attribution follows the displayed build while a swap is pending.
  const [shownOrigin, setShownOrigin] = useState<StageOrigin>(source.origin);
  const shownVersion = shownOrigin.version ?? null;
  const journalBridge = useStudioJournalRecorder(
    frameRef,
    shownHtml,
    shownOrigin.artifactVersion ?? shownVersion ?? 'unknown',
  );
  const journalAttachment = useJournalAttachment();
  const shownCheck = checkVerdict ? checkVerdict(shownVersion) : null;
  // The gate checking the played build is the fast path.
  const gateIsNews = Boolean(deliveryInGate) && shownCheck !== 'checking';
  useEffect(() => onShownVersionChange?.(shownVersion), [shownVersion, onShownVersionChange]);
  const [pendingHtml, setPendingHtml] = useState<string | null>(null);
  const [pendingOrigin, setPendingOrigin] = useState<StageOrigin | null>(null);
  const [shimmer, setShimmer] = useState(false);
  // Last player input — a ref, so tracking it never re-renders.
  const lastInputAtRef = useRef(0);
  // True while a pointer or touch is held down.
  const pointerHeldRef = useRef(false);
  const inputIdleTimerRef = useRef<number | null>(null);
  // Bumped by every applySwap, to detect a swap superseded mid-flight.
  const swapGenerationRef = useRef(0);
  const lastGoodRef = useRef<string | null>(source.rawHtml);
  const lastGoodOriginRef = useRef<StageOrigin>(source.origin);
  const lastGoodAtRef = useRef<number | null>(source.origin.at);

  const [status, setStatus] = useState<StageStatus>(source.rawHtml ? { kind: 'ready' } : { kind: 'empty' });
  const setStatusAndReport = useCallback(
    (next: StageStatus) => {
      setStatus(next);
      onStatusChange?.(next);
    },
    [onStatusChange],
  );

  const [idle, setIdle] = useState(false);
  const { frameLoaded, onFrameLoad, versionReady, announceNewVersion } = useStageLifecycleOverlays({
    frameRef,
    shownHtml,
    stageHidden,
    idle,
  });
  const idleTimerRef = useRef<number | null>(null);
  const shimmerTimeoutRef = useRef<number | null>(null);
  const swapWatchRef = useRef<{ stop: () => void } | null>(null);
  // A swap watch can outlive a posture change; crash handling reads it fresh.
  const postureRef = useRef(posture);
  postureRef.current = posture;
  const stageHiddenRef = useRef(stageHidden);
  stageHiddenRef.current = stageHidden;

  useEffect(() => {
    return () => {
      if (shimmerTimeoutRef.current !== null) {
        window.clearTimeout(shimmerTimeoutRef.current);
      }
    };
  }, []);

  const reducedMotion =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Reacts only to a new source, not a bare posture change.
  useEffect(() => {
    const next = source.rawHtml;
    if (next === shownHtml) {
      setShownOrigin(source.origin);
      return;
    }
    const inputActive = pointerHeldRef.current || Date.now() - lastInputAtRef.current < INPUT_IDLE_MS;
    if (posture === 'play' && shownHtml !== null && inputActive) {
      setPendingHtml(next);
      setPendingOrigin(source.origin);
      return;
    }
    applySwap(next, source.origin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    source.rawHtml,
    source.origin.kind,
    source.origin.at,
    source.origin.versionLabel,
    source.origin.version,
    source.origin.artifactVersion,
  ]);

  // Applies a held swap once input idles, or on leaving play.
  useEffect(() => {
    if (pendingHtml === null) return;
    if (posture !== 'play') {
      applySwap(pendingHtml, pendingOrigin ?? source.origin);
      setPendingHtml(null);
      setPendingOrigin(null);
      return undefined;
    }
    let cancelled = false;
    const tryApply = () => {
      if (cancelled) return;
      const idleFor = Date.now() - lastInputAtRef.current;
      if (idleFor >= INPUT_IDLE_MS && !pointerHeldRef.current) {
        void applySwapPreservingState(pendingHtml, pendingOrigin ?? source.origin);
        setPendingHtml(null);
        setPendingOrigin(null);
        return;
      }
      const wait = idleFor >= INPUT_IDLE_MS ? INPUT_IDLE_MS : INPUT_IDLE_MS - idleFor;
      inputIdleTimerRef.current = window.setTimeout(tryApply, wait);
    };
    tryApply();
    return () => {
      cancelled = true;
      if (inputIdleTimerRef.current !== null) window.clearTimeout(inputIdleTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHtml, posture]);

  function applySwap(next: string | null, origin: StageOrigin) {
    swapGenerationRef.current += 1;
    swapWatchRef.current?.stop();
    const hadHtml = shownHtml !== null;
    const showShimmer = !reducedMotion && next != null && hadHtml;
    setShimmer(showShimmer);
    setShownHtml(next);
    setShownOrigin(origin);
    setStatusAndReport(next ? { kind: 'ready' } : { kind: 'empty' });
    if (next && hadHtml) announceNewVersion();
    if (next) watchSwappedDocument(next, origin);
    if (showShimmer) {
      if (shimmerTimeoutRef.current !== null) {
        window.clearTimeout(shimmerTimeoutRef.current);
      }
      shimmerTimeoutRef.current = window.setTimeout(() => {
        setShimmer(false);
        shimmerTimeoutRef.current = null;
      }, 400);
    }
  }

  // Snapshots, swaps, then retries restoring — a no-op without .persist().
  async function applySwapPreservingState(next: string, origin: StageOrigin) {
    const generation = swapGenerationRef.current;
    const snapshot = await requestStateSnapshot(frameRef.current);
    // A newer swap already landed while snapshotting — this one is stale.
    if (swapGenerationRef.current !== generation) return;
    applySwap(next, origin);
    if (snapshot === null) return;
    const myGeneration = swapGenerationRef.current;
    for (const delay of STATE_RESTORE_RETRY_DELAYS_MS) {
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      if (swapGenerationRef.current !== myGeneration) return;
      if (await requestStateRestore(frameRef.current, snapshot)) return;
    }
  }

  // Mark candidate as lastGood only after watch passes without crash and with paint.
  function watchSwappedDocument(candidate: string, origin: StageOrigin) {
    const stop = watchSwap(() => frameRef.current, {
      crash: reportCrash,
      blank: () => setStatusAndReport({ kind: 'drew-nothing' }),
      drew: () => setStatusAndReport({ kind: 'ready' }),
      good: () => {
        lastGoodRef.current = candidate;
        lastGoodOriginRef.current = origin;
        lastGoodAtRef.current = origin.at ?? Date.now();
      },
      hidden: () => stageHiddenRef.current,
    });
    swapWatchRef.current = { stop };
  }

  // Stop watch timers on unmount so stale candidates never call setState.
  useEffect(() => () => swapWatchRef.current?.stop(), []);

  function reportCrash(message: string) {
    if (postureRef.current === 'play') {
      // Restore last good document immediately while playing.
      const good = lastGoodRef.current;
      setShownHtml(good);
      setShownOrigin(lastGoodOriginRef.current);
      setStatusAndReport(good ? { kind: 'crashed', message } : { kind: 'empty' });
      return;
    }
    // Watch posture: keep the crash visible for creator and agent.
    setStatusAndReport({ kind: 'crashed', message });
  }

  function recoverToLastGood() {
    const good = lastGoodRef.current;
    swapWatchRef.current?.stop();
    setShownHtml(good);
    setShownOrigin(lastGoodOriginRef.current);
    setStatusAndReport(good ? { kind: 'ready' } : { kind: 'empty' });
  }

  useEffect(() => {
    onNewerStageWaiting?.(pendingHtml !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHtml]);

  // Idle throttle (A5): 10 minutes with no swap and no activity while watching.
  const resetIdle = useCallback(() => {
    setIdle(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (posture !== 'watch') return;
    idleTimerRef.current = window.setTimeout(() => {
      setIdle(true);
      postGameHostMessage(frameRef.current, { type: 'pause' });
    }, IDLE_THROTTLE_MS);
  }, [posture]);

  useEffect(() => {
    resetIdle();
    if (posture !== 'watch') return;
    const onActivity = () => resetIdle();
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [posture, resetIdle, shownHtml]);

  function resumeFromIdle() {
    setIdle(false);
    postGameHostMessage(frameRef.current, { type: 'resume' });
    resetIdle();
  }

  // Resume from idle throttle and unmute when entering play posture.
  useEffect(() => {
    if (posture !== 'play') return;
    postGameHostMessage(frameRef.current, { type: 'resume' });
  }, [posture]);

  // Watch posture stays muted; play posture is audible.
  useEffect(() => {
    if (!shownHtml) return;
    const muted = posture === 'watch';
    for (let attempt = 0; attempt < 4; attempt++) {
      window.setTimeout(() => postGameHostMessage(frameRef.current, { type: 'setSound', muted }), attempt * 250);
    }
  }, [posture, shownHtml]);

  useEffect(() => {
    if (posture !== 'watch') return;
    const onVisibility = () => {
      if (stageHidden) return;
      postGameHostMessage(frameRef.current, { type: document.visibilityState === 'hidden' ? 'pause' : 'resume' });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [posture, stageHidden]);

  // Play posture: absorbed from StudioPlaytestPanel's theater internals.
  const active = posture === 'play' && Boolean(shownHtml);
  const { paused, snapshot, instrumentation, pause, resume, clearSnapshot } = useCreatorPlaytest(frameRef, active);
  useGameTelemetry(
    slug ?? '',
    frameRef,
    telemetryEnabled && Boolean(slug) && shownOrigin.kind === 'delivered' && active && !stageHidden,
    undefined,
    active && !covered && !stageHidden && !paused && !idle,
    undefined,
    shownOrigin.artifactVersion,
  );
  const requestWatch = useCallback(() => onPostureChange('watch'), [onPostureChange]);
  const onGameActivity = useCallback(() => {
    lastInputAtRef.current = Date.now();
    // The sandboxed frame eats these events, so the status poll cannot see them.
    noteStudioInteraction();
    onPlayActivity?.();
  }, [onPlayActivity]);
  const onPointerHeldChange = useCallback((held: boolean) => {
    pointerHeldRef.current = held;
    // A release restarts the idle countdown from now.
    if (!held) lastInputAtRef.current = Date.now();
  }, []);
  useGamePlayer(frameRef, active, requestWatch, undefined, onGameActivity, undefined, onPointerHeldChange);
  const studioAuth = useGameAuthBridge(frameRef, { interactive: active && !covered && !stageHidden });
  const { modalOpen: studioAuthOpen, closeModal: closeStudioAuth } = studioAuth;
  const editorBridgeActive = Boolean(shownHtml) && Boolean(editable) && (posture === 'play' || covered || editing);
  const editorBridge = useEditorDraftBridge(frameRef, editorBridgeActive, slug, Boolean(editable), shownHtml);
  useEffect(() => {
    if (!editorPushRef) return undefined;
    editorPushRef.current = editorBridgeActive ? editorBridge.push : null;
    return () => {
      if (editorPushRef.current === editorBridge.push) editorPushRef.current = null;
    };
  }, [editorPushRef, editorBridge.push, editorBridgeActive]);
  useEffect(() => {
    onEditorControllerChange?.(editorBridge.controller);
    return () => onEditorControllerChange?.(null);
  }, [editorBridge.controller, onEditorControllerChange]);

  // Escape closes the topmost layer first (Workstream C's ground-state rule test):
  // while a surface covers the stage (shelf, Details, Edit), that surface owns Escape
  // and this must stay quiet — only an *uncovered* play posture is the topmost layer.
  useEffect(() => {
    if (posture !== 'play' || covered) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (studioAuthOpen) closeStudioAuth();
      else requestWatch();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [posture, covered, requestWatch, studioAuthOpen, closeStudioAuth]);

  const { noteText, setNoteText, sendState, setSendState, sendError, promptOpen, attachedPng, trimmedNote, sendNote } =
    useStageFeedback({
      token,
      published,
      posture,
      paused,
      snapshot,
      instrumentation,
      clearSnapshot,
      resume,
      onImproved,
      journalAttachment,
      journalEnabled,
    });

  const stageClasses = [
    'studio-stage',
    `is-${posture}`,
    covered ? 'is-covered' : '',
    idle ? 'is-idle' : '',
    shimmer ? 'is-shimmering' : '',
    status.kind === 'crashed' || status.kind === 'drew-nothing' ? 'is-dead' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const showLoadingCover = !assembling && (!shownHtml || !frameLoaded);

  return (
    <div className={stageClasses}>
      {shownHtml ? (
        <StageFrameBox>
          <GameFrame
            frameRef={frameRef}
            title={title}
            html={shownHtml}
            agentBridge={journalBridge}
            embed
            autoFocus={posture === 'play'}
            onFrameLoad={onFrameLoad}
          />
        </StageFrameBox>
      ) : (
        <div className="studio-stage-void" aria-hidden="true" />
      )}
      <StudioStageLoadingCover title={title} coverUrl={coverUrl} visible={showLoadingCover} />
      <StudioStageVersionReadyPill visible={versionReady} label={t('studioShell.newVersionReady')} />

      {idle ? (
        <button type="button" className="studio-stage-idle-poster" onClick={resumeFromIdle}>
          <PixelIcon name="play" size={16} />
          <span>{t('studioPanel.stage.idleResume')}</span>
        </button>
      ) : null}

      {status.kind === 'crashed' || status.kind === 'drew-nothing' ? (
        <div className="studio-stage-card is-crashed" role="alert">
          <p className="studio-stage-card-title">
            {status.kind === 'crashed' ? t('studioPanel.stage.crashedTitle') : t('studioPanel.stage.drewNothingTitle')}
          </p>
          {status.kind === 'crashed' ? <code className="studio-stage-card-detail">{status.message}</code> : null}
          <div className="studio-stage-card-actions">
            {status.kind === 'crashed' && onFixIt ? (
              <button type="button" className="primary-btn" onClick={() => onFixIt(status.message)}>
                <PixelIcon name="wrench" size={12} /> {t('studioPanel.stage.fixIt')}
              </button>
            ) : null}
            <button
              type="button"
              className={status.kind === 'crashed' && onFixIt ? 'secondary-btn' : 'primary-btn'}
              onClick={recoverToLastGood}
              disabled={!lastGoodRef.current}
            >
              <PixelIcon name="undo" size={12} />{' '}
              {t('studioPanel.stage.backTo', { time: formatClock(lastGoodAtRef.current ?? Date.now()) })}
            </button>
          </div>
        </div>
      ) : null}

      {promptOpen ? (
        <div className="studio-stage-sheet status-feedback">
          <h3 className="status-feedback-title">{t('studioPanel.playtest.promptTitle')}</h3>
          <p className="status-feedback-hint">{t('studioPanel.playtest.promptHint')}</p>
          {attachedPng ? (
            <figure className="studio-playtest-shot">
              <img src={`data:image/png;base64,${attachedPng}`} alt="" />
            </figure>
          ) : null}
          <textarea
            className="status-feedback-input"
            value={noteText}
            onChange={(event) => {
              setNoteText(event.target.value);
              if (sendState === 'sent') setSendState('idle');
            }}
            placeholder={t('studioPanel.playtest.placeholder')}
            rows={3}
            maxLength={2000}
          />
          {journalEnabled ? (
            <JournalAttachmentControl attachment={journalAttachment} disabled={sendState === 'sending'} />
          ) : null}
          <div className="status-feedback-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={() => void sendNote()}
              disabled={sendState === 'sending' || trimmedNote.length < 10}
            >
              {sendState === 'sending' ? t('studioPanel.improve.sending') : t('studioPanel.playtest.submit')}
            </button>
            {sendState === 'sent' ? (
              <span className="status-feedback-sent">
                <PixelIcon name="check" size={13} /> {t('studioPanel.improve.sent')}
              </span>
            ) : null}
          </div>
          {sendError ? <p className="error">{sendError}</p> : null}
        </div>
      ) : null}

      <StudioStageStatusbar
        shownOrigin={shownOrigin}
        publishedAt={publishedAt}
        versionsSlot={posture === 'watch' ? versionsSlot : null}
        stageStatus={status}
        deliveryInGate={gateIsNews}
        newerStageWaiting={Boolean(newerStageWaiting) || pendingHtml !== null}
        check={shownCheck}
        posture={posture}
        shownHtml={shownHtml}
        paused={paused}
        onPause={pause}
        onResume={resume}
        onRequestWatch={requestWatch}
        onPlayAndNote={() => onPostureChange('play')}
        isMaximized={isStageMaximized}
        onToggleMaximized={onToggleStageMaximized}
      />
      <AuthModal
        isOpen={studioAuth.modalOpen}
        onClose={studioAuth.closeModal}
        title={t('auth.gameSignInTitle')}
        subtitle={t('auth.gameSignInSubtitle', { game: title })}
      />
    </div>
  );
}

function formatClock(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
