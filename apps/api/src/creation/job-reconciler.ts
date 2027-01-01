import { retryClosedPreviewDream } from './closed-preview-dream-retry.js';
import { deriveGateStatusString, derivePreviewGateStatus } from '@gamedevpl/contract';
import type { AgentBackend } from '../agent-surface/agent-backend.js';
import { isSettledAgentState } from '../platform/agent-state.js';
import { currentSessionFinished, endedExplicitly } from './preview-round-close.js';
import { lastRoundActivityAt } from '../platform/quiet-round.js';
import type { GamesStore } from '../delivery/games-store.js';
import {
  builderLabelFromRecord,
  failedStageFromProgress,
  logDeliveryGateVerdict,
  type DeliveryGateStatus,
} from '../platform/delivery-metrics.js';
import { activeGateHold, endHeldSession } from '../platform/gate-hold.js';
import type { Store, SubmissionRecord } from '../platform/store.js';
import { hasPendingGateRepair } from '../platform/gate-repair-sweep.js';
import { canTransition, reconcileAgentObservation, type JobState, type JobTransition } from './job-state.js';
import { sessionUsageOpen } from './session-usage-open.js';
import { clearObserveFailures, noteObserveFailure } from './session-crash.js';
import { recordSessionCrash } from './session-crash-record.js';

// A logger, narrowed to what the reconcilers actually call on it.
interface ReconcilerLog {
  error: (context: object, message: string) => void;
  warn: (context: object, message: string) => void;
  info: (context: object, message: string) => void;
}

export interface JobReconcilerDeps {
  store: Store | undefined;
  gamesStore: GamesStore | undefined;
  log: ReconcilerLog;
  now: () => number;

  // How long a job stays silent before its backend is asked.
  observeQuietMs: number;

  // Sessions that finish without uploading get this many second chances.
  maxDeliveryNudges: number;
  backendForRecord: (record: SubmissionRecord) => Promise<AgentBackend | undefined>;
  releaseWorkspace: (
    jobId: number,
    workspace: string,
    log: { error: (context: object, message: string) => void },
    backendName?: string,
  ) => Promise<void>;
  resumeBuild: (input: {
    jobId: number;
    feedback: string;
    locale: string;
    log: { error: (context: object, message: string) => void };
    undelivered?: boolean;
  }) => Promise<unknown>;
  acknowledgeBuilderHandoff: (input: {
    jobId: number;
    acknowledgedAt: string;
    log: { error: (context: object, message: string) => void };
  }) => Promise<{ started: boolean; reason?: string }>;

  // N1: delivery's own gate reads, injected rather than imported across buckets.
  probeGateCrash: (
    record: SubmissionRecord,
    deps: {
      store: (Pick<Store, 'recordJobTransition'> & Partial<Pick<Store, 'recordJobCost'>>) | null;
      gamesStore: GamesStore | undefined;
      log: ReconcilerLog;
      now: () => number;
    },
  ) => Promise<JobTransition | null>;
  postGateScreenshot: (input: {
    store: Store;
    gamesStore: GamesStore;
    jobId: number;
    slug: string;
    version: string;
    screenshotPath: string;
  }) => Promise<{ id: string } | null>;
  // Awaited on every read of a green preview; receiver dedupes.
  onPreviewGateGreen?: (input: {
    record: SubmissionRecord;
    version: string;
    screenshotPath?: string;
  }) => Promise<void> | void;
  // Fired after a gate screenshot lands, to bust the media cache.
  onGateScreenshotPosted?: (jobId: number) => void;
  onGateRed?: (input: { record: SubmissionRecord; version: string; report: string }) => Promise<boolean>;
}

export interface JobReconciler {
  reconcileNativeJob(record: SubmissionRecord): Promise<JobTransition | null>;
  reconcileGateVerdict(record: SubmissionRecord, sweep?: boolean): Promise<JobTransition | null>;
}

// Reads what happened to a round and moves the job onto it.

// Two authorities: the agent's own session, and our gate's verdict.
export function createJobReconciler(deps: JobReconcilerDeps): JobReconciler {
  const {
    store,
    gamesStore,
    log,
    now,
    observeQuietMs,
    maxDeliveryNudges,
    backendForRecord,
    releaseWorkspace,
    resumeBuild,
    acknowledgeBuilderHandoff,
    probeGateCrash,
    postGateScreenshot,
    onPreviewGateGreen,
    onGateScreenshotPosted,
    onGateRed,
  } = deps;

  // Asks the backend what happened to a job whose agent went quiet.

  // The build channel only carries good news; a dead session reports nothing.

  // Without this a page says building until the end of time.

  // Throttled by the status cache and by the quiet window above.
  async function reconcileNativeJob(record: SubmissionRecord): Promise<JobTransition | null> {
    if (!store) return null;
    const selected = await backendForRecord(record);
    if (!selected) return null;
    const refs = record.dispatch?.refs;
    if (!refs || refs.length === 0) return null;
    const state = record.state ?? 'queued';
    const lastRef = refs[refs.length - 1];
    // Cost settles apart from state: usage is final at session end.

    // A placeholder credit stays until an observation overwrites it.
    const costPending = (record.costs ?? []).some(
      (entry) => entry.kind === 'agent_session' && entry.ref === lastRef && !entry.creditsMeasured && !entry.tokens,
    );
    const repairNeedsObservation = hasPendingGateRepair(record);
    const usageOpen = sessionUsageOpen(record, lastRef, now());
    // Observe lifecycle only while the agent's lifecycle is still the question.

    // Past the agent, a session is no longer authoritative for state.
    const agentActive = state === 'queued' || state === 'dispatched' || state === 'building';
    if (!agentActive && !costPending && !usageOpen && !repairNeedsObservation) return null;
    const quietFrom = record.lastAgentSignalAt ?? record.stateSince ?? record.createdAt;
    const silence = now() - Date.parse(quietFrom);
    // A job whose branch we never learned is always asked about.

    // Without the branch a revision restarts the game from nothing.
    const needsWorkspace = !record.dispatch?.workspace && selected.name !== 'self';
    // Self rounds project from channel signals, so ask on the first signal.
    const selfNeedsProjection =
      selected.name === 'self' && agentActive && Boolean(record.lastAgentSignalAt) && state !== 'building';
    // Platform tasks sit queued while GitHub boots; that is not quiet building.

    // Ask every poll, so building comes from a signal not a timer.
    const awaitingSessionStart = selected.name !== 'self' && (state === 'queued' || state === 'dispatched');
    // Cost-only polls skip the quiet window; the session is already done.
    if (
      !needsWorkspace &&
      !selfNeedsProjection &&
      !awaitingSessionStart &&
      agentActive &&
      (!Number.isFinite(silence) || silence < observeQuietMs)
    ) {
      return null;
    }
    // The last ref owns the job; a resume superseded the others.

    // Its own try, so only a vendor error counts toward session_crashed.
    let observation;
    try {
      observation = await selected.observe(lastRef, {
        hasCandidate: Boolean(
          record.deliveredVersion && (!record.previewVersion || record.deliveredVersion === record.previewVersion),
        ),
        // Pull-delivery backends harvest inside observe.
        jobId: record.jobId,
        ...(record.slug ? { slug: record.slug } : {}),
        // Durable generation — process memory is empty after restart.
        roundGeneration: record.roundGeneration ?? 1,
      });
      clearObserveFailures(lastRef);
    } catch (error) {
      log.error({ err: error, jobId: record.jobId }, 'agent observation failed');
      if (!noteObserveFailure(lastRef)) return null;
      return recordSessionCrash(store, record, lastRef, now);
    }
    try {
      if (!observation) return null;
      if (observation.sessionTokens) {
        try {
          await store.setJobCostTokens(record.jobId, lastRef, observation.sessionTokens);
        } catch (error) {
          log.error({ err: error, jobId: record.jobId }, 'could not reconcile agent session tokens');
        }
      }
      // Stamped once, by whichever poll first sees the session settled.
      if (isSettledAgentState(observation.state)) {
        try {
          await store.setJobCostFinished(record.jobId, lastRef, new Date(now()).toISOString(), observation.state);
        } catch (error) {
          log.error({ err: error, jobId: record.jobId }, 'could not record when an agent session finished');
        }
      }
      // Persist vendor state even when the job does not move.
      if (observation.state !== record.agentState || lastRef !== record.agentStateRef) {
        try {
          await store.setSubmissionAgentState(record.jobId, observation.state, lastRef);
        } catch (error) {
          log.error({ err: error, jobId: record.jobId }, 'could not store agent task state');
        }
      }
      // Re-read after harvest; do not skip the gate.
      const fresh = await store.getSubmission(record.jobId);
      const stateAfterObserve = (fresh?.state ?? state) as JobState;
      const stillAgentActive =
        stateAfterObserve === 'queued' || stateAfterObserve === 'dispatched' || stateAfterObserve === 'building';
      // Cost-only poll past the agent: write credits and stop.

      // A late transition would snatch a delivered candidate back.
      if (!stillAgentActive) return null;
      if (observation.workspace && observation.workspace !== record.dispatch?.workspace) {
        await store.setDispatchWorkspace(record.jobId, observation.workspace);
        // Learning the branch proves it forked, so the seed has no reader.

        // The tightest safe lifetime: earlier could delete under a cloning session.
        if (record.dispatch?.seedWorkspace && record.dispatch.seedWorkspace !== observation.workspace) {
          await releaseWorkspace(record.jobId, record.dispatch.seedWorkspace, log, record.dispatch.backend);
          await store.clearDispatchSeedWorkspace(record.jobId);
        }
      }
      const result = reconcileAgentObservation(stateAfterObserve, observation);
      if (!result) return null;
      // Stale: a handoff already dispatched a newer ref.
      if (fresh?.dispatch?.refs.at(-1) !== lastRef) return null;

      // A closed gate refused its delivery; only cancel ends that round.
      const settled = isSettledAgentState(observation.state) && observation.state !== 'cancelled';
      if (settled && (await endHeldSession(store, fresh))) return null;
      const deliveredThisRound = (fresh?.roundDeliveryCount ?? record.roundDeliveryCount ?? 0) > 0;
      // A preview is not publish readiness; its own gate verdict decides.
      if (result.reason === 'task_completed_without_delivery' && deliveredThisRound) {
        return fresh ? reconcileGateVerdict(fresh) : null;
      }
      // Delivered and ended: the gate decides, not the session.
      if (result.to === 'failed' && deliveredThisRound && fresh && endedExplicitly(fresh)) {
        return reconcileGateVerdict(fresh);
      }
      // Judged from our own record, never from what the session claims.
      if (result.reason === 'task_completed_without_delivery' && (record.deliveryNudges ?? 0) < maxDeliveryNudges) {
        const nudges = await store.recordDeliveryNudge(record.jobId);
        // Counted before dispatch, so a throw still spends the budget.
        if (nudges <= maxDeliveryNudges) {
          log.warn(
            { jobId: record.jobId, nudge: nudges, workspace: record.dispatch?.workspace },
            'session finished without delivering; sending it back',
          );
          await resumeBuild({
            jobId: record.jobId,
            feedback: '',
            locale: record.locale ?? 'en',
            log,
            undelivered: true,
          });
          // resumeBuild already moved the job back; reporting a failure would lie.
          return null;
        }
      }

      const transition: JobTransition = {
        to: result.to,
        at: new Date(now()).toISOString(),
        by: 'reconciler',
        reason: result.reason,
      };
      const recorded = await store.recordJobTransition(record.jobId, transition);
      return recorded ? transition : null;
    } catch (error) {
      // Best effort: the answer is the status the record already has.
      log.error({ err: error, jobId: record.jobId }, 'agent observation failed');
      return null;
    }
  }

  async function tryGateRepair(record: SubmissionRecord, version: string, report: string): Promise<boolean> {
    if (!onGateRed || !store) return false;
    const latest = await store.getSubmission(record.jobId);
    if (latest && hasPendingGateRepair(latest)) await reconcileNativeJob(latest);
    return onGateRed({ record, version, report });
  }

  async function reconcileGateVerdict(record: SubmissionRecord): Promise<JobTransition | null> {
    // An older preview's verdict must not close over a waiting version.
    if (!gamesStore || !store || !record.slug || activeGateHold(record)) return null;
    const state = record.state ?? 'queued';
    const redPendingRepair =
      state === 'needs_changes' && ['gate_red', 'kit_outdated'].includes(record.transitions?.at(-1)?.reason ?? '');
    try {
      if (state === 'needs_changes' && record.transitions?.at(-1)?.reason === 'gate_crashed')
        return probeGateCrash(record, { store, gamesStore, log, now });
      if (state !== 'building' && state !== 'submitted' && !redPendingRepair) {
        if (state === 'ready_for_review') await retryClosedPreviewDream(record, gamesStore, onPreviewGateGreen, now);
        return null;
      }
      const roundGeneration = record.roundGeneration ?? 1;
      // Retained versions may belong to an older round.

      // Previews first, accepting only this round's manifest.
      const candidateVersions = [record.previewVersion, record.deliveredVersion].filter(
        (version, index, versions): version is string => Boolean(version) && versions.indexOf(version) === index,
      );
      let version: string | undefined;
      let manifest: Awaited<ReturnType<GamesStore['getManifest']>> = null;
      // In `submitted` a newer preview must not hide the publish verdict.
      if (state === 'submitted' && record.deliveredVersion && record.previewVersion !== record.deliveredVersion) {
        const delivered = await gamesStore.getManifest(record.slug, record.deliveredVersion);
        if (delivered?.roundGeneration === roundGeneration && delivered.gate) {
          version = record.deliveredVersion;
          manifest = delivered;
        }
      }
      for (const candidate of version ? [] : candidateVersions) {
        const candidateManifest = await gamesStore.getManifest(record.slug, candidate);
        if (candidateManifest?.roundGeneration === roundGeneration) {
          version = candidate;
          manifest = candidateManifest;
          break;
        }
      }
      if (!version || !manifest) return probeGateCrash(record, { store, gamesStore, log, now });
      const emitGateMetric = async (input: {
        mode: 'preview' | 'publish';
        outcome: 'passed' | 'failed';
        status: DeliveryGateStatus;
        failedStage?: ReturnType<typeof failedStageFromProgress>;
      }) => {
        const key = `${version}:${input.status}`;
        if (record.roundLastGateMetricKey === key) return;
        await store.setRoundLastGateMetricKey(record.jobId, key);
        record.roundLastGateMetricKey = key;
        logDeliveryGateVerdict(log, {
          jobId: record.jobId,
          roundGeneration,
          builder: builderLabelFromRecord(record.builder, record.dispatch?.backend),
          mode: input.mode,
          outcome: input.outcome,
          status: input.status,
          ...(input.failedStage ? { failedStage: input.failedStage } : {}),
        });
      };

      const verdict = manifest?.gate;
      if (verdict && record.deliveredVersion) {
        if (redPendingRepair && verdict.green) return null;
        const status: DeliveryGateStatus = deriveGateStatusString(verdict);
        await emitGateMetric({
          mode: 'publish',
          outcome: verdict.green ? 'passed' : 'failed',
          status,
          ...(verdict.green ? {} : { failedStage: failedStageFromProgress(manifest?.gateProgress?.stage) }),
        });
        // Green means publishable, never published.

        // The human review it waits for is the moderation boundary.
        const to = verdict.green ? 'ready_for_review' : 'needs_changes';
        if (!redPendingRepair && !canTransition(state, to)) return null;
        const transition: JobTransition = {
          to,
          at: verdict.ranAt,
          by: 'gate',
          reason: verdict.green ? 'gate_green' : verdict.status === 'kit_outdated' ? 'kit_outdated' : 'gate_red',
        };
        const recorded = redPendingRepair || (await store.recordJobTransition(record.jobId, transition));
        if (!recorded) return null;
        // The outgoing token just died; resume any pending handoff now.
        if (to === 'ready_for_review' && record.builderHandoff?.awaitsAgentAck) {
          await acknowledgeBuilderHandoff({
            jobId: record.jobId,
            acknowledgedAt: transition.at,
            log,
          }).catch((error) => {
            log.error({ err: error, jobId: record.jobId }, 'failed to resume handoff at round close');
          });
        }
        // First time acting on this verdict: post the capture frame.

        // The creator sees what the platform check saw, on the usual path.
        if (verdict.screenshot && !redPendingRepair) {
          try {
            await postGateScreenshot({
              store,
              gamesStore,
              jobId: record.jobId,
              slug: record.slug,
              version: record.deliveredVersion,
              screenshotPath: verdict.screenshot,
            });
            onGateScreenshotPosted?.(record.jobId);
          } catch (error) {
            log.warn({ err: error, jobId: record.jobId }, 'could not post gate screenshot');
          }
        }
        if (!verdict.green) {
          const repairing = await tryGateRepair(
            record,
            version,
            verdict.report ?? 'The publish gate rejected this delivery.',
          );
          if (repairing)
            return { to: 'dispatched', at: new Date(now()).toISOString(), by: 'reconciler', reason: 'gate_repair' };
        }
        return redPendingRepair ? null : transition;
      }
      // mode=preview never writes manifest.gate — still emit metrics for green/red.
      const preview = manifest?.previewGate;
      if (!preview) return probeGateCrash(record, { store, gamesStore, log, now });
      if (redPendingRepair && preview.green) return null;
      await emitGateMetric({
        mode: 'preview',
        outcome: preview.green ? 'passed' : 'failed',
        status: derivePreviewGateStatus(preview),
        ...(preview.green ? {} : { failedStage: failedStageFromProgress(manifest?.gateProgress?.stage) }),
      });
      if (preview.green) {
        const dream = (current: SubmissionRecord) =>
          onPreviewGateGreen?.({
            record: current,
            version,
            ...(preview.screenshot ? { screenshotPath: preview.screenshot } : {}),
          });
        // Manual rounds have no agent session to wait for.
        const builderFinished = !record.dispatch?.refs.length || currentSessionFinished(record);
        const sealable = state === 'building' && builderFinished && record.deliveredVersion !== version;
        if (!sealable || !canTransition(state, 'ready_for_review')) {
          await dream(record);
          // The publish delivery still owes a verdict; probe its gate.
          return state === 'submitted' ? probeGateCrash(record, { store, gamesStore, log, now }) : null;
        }
        const at = new Date(now()).toISOString();
        const transition: JobTransition = { to: 'ready_for_review', at, by: 'gate', reason: 'preview_gate_green' };
        // Guarded: a handoff may have opened a newer round since this read.
        const guard = {
          activityAt: lastRoundActivityAt(record),
          roundGeneration: record.roundGeneration ?? 1,
          dispatchRef: record.dispatch?.refs.at(-1) ?? null,
          previewVersion: record.previewVersion,
          deliveredVersion: record.deliveredVersion,
        };
        if (!(await store.recordJobTransition(record.jobId, transition, guard))) return null;
        // Sealing opens a generation; a dream claimed before it is superseded.
        const sealed = await store.getSubmission(record.jobId);
        if (sealed) await dream(sealed);
        // Same as the publish path: the closed round resumes a pending handoff.
        if (record.builderHandoff?.awaitsAgentAck) {
          await acknowledgeBuilderHandoff({ jobId: record.jobId, acknowledgedAt: at, log }).catch((error) => {
            log.error({ err: error, jobId: record.jobId }, 'failed to resume handoff at round close');
          });
        }
        return transition;
      }
      const to = 'needs_changes' as const;
      if (!redPendingRepair && !canTransition(state, to)) return null;
      const transition: JobTransition = {
        to,
        at: preview.ranAt,
        by: 'gate',
        reason: preview.status === 'kit_outdated' ? 'kit_outdated' : 'gate_red',
      };
      const recorded = redPendingRepair || (await store.recordJobTransition(record.jobId, transition));
      if (!recorded) return null;
      if (preview.screenshot && !redPendingRepair) {
        try {
          await postGateScreenshot({
            store,
            gamesStore,
            jobId: record.jobId,
            slug: record.slug,
            version,
            screenshotPath: preview.screenshot,
          });
          onGateScreenshotPosted?.(record.jobId);
        } catch (error) {
          log.warn({ err: error, jobId: record.jobId }, 'could not post gate screenshot');
        }
      }
      const repairing = await tryGateRepair(
        record,
        version,
        preview.report ?? 'The preview gate rejected this delivery.',
      );
      if (repairing)
        return { to: 'dispatched', at: new Date(now()).toISOString(), by: 'reconciler', reason: 'gate_repair' };
      return redPendingRepair ? null : transition;
    } catch (error) {
      log.error({ err: error, jobId: record.jobId }, 'could not read the gate verdict');
      return null;
    }
  }
  return { reconcileNativeJob, reconcileGateVerdict };
}
