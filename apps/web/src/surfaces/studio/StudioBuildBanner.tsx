import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildBarModel } from '../../buildBarModel.js';
import { PixelIcon } from '../../PixelIcon.js';
import { abandonSubmission, buildMediaUrl, type SubmissionStatus } from '../../submissionApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioRetryGateButton } from './StudioRetryGateButton.js';

export function StudioBuildBanner({
  game,
  status,
  token,
  snapshot,
  onSwitchToPlatform,
  onSendErrorsToOwnAgent,
  onFixWithAssistant,
  onOpenManageRemoval,
  onOpenMedia,
  onAbandoned,
  onRetried,
}: {
  game: StudioShelfGame;
  status: SubmissionStatus | null;
  token: string;
  snapshot: StudioPublishSnapshot;
  onSwitchToPlatform: () => Promise<void>;
  onSendErrorsToOwnAgent: () => void;
  onFixWithAssistant: () => void;
  onOpenManageRemoval: () => void;
  onOpenMedia?: () => void;
  onAbandoned: (token: string) => void | Promise<void>;
  onRetried: () => void;
}) {
  const { t } = useTranslation();
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status) return null;

  const checklist = status.progress?.checklist ?? [];
  const reported = status.events?.find((ev) => ev.progress)?.progress;
  const doneCount = reported?.done ?? checklist.filter((item) => item.checked).length;
  const totalCount = reported?.total ?? checklist.length;
  const latestEvent = status.events?.[0] ?? null;
  const currentChecklistItem = checklist.find((item) => !item.checked);
  const activeStepText =
    latestEvent?.text?.trim() || currentChecklistItem?.text?.trim() || status.progress?.note?.trim() || null;
  const activeStepKicker = latestEvent?.step ? t(`statusView.progress.steps.${latestEvent.step}`) : null;
  const latestShot = status.media?.[0] ?? null;
  const gateBar = buildBarModel(status, t, { liveVersion: game.publishedVersion });
  const latestBuild = status.recentBuilds?.[0];
  const isGateFailure = status.status === 'needs_changes' || latestBuild?.verdict === 'red' || Boolean(status.failure);
  const isTimeout = status.failure?.reason === 'timed_out' || latestBuild?.status === 'timed_out';
  const isCrashed = status.failure?.reason === 'crashed' || latestBuild?.status === 'crashed';
  const platformUnavailable = status.platformBuilder?.available === false;

  const showAgentProgress =
    status.status === 'building' || status.status === 'queued' || (totalCount > 0 && doneCount < totalCount);
  const showGateProgress = Boolean(
    gateBar && (gateBar.state === 'running' || gateBar.state === 'starting' || gateBar.state === 'waiting'),
  );

  const runAbandon = async () => {
    setBusy(true);
    setError(null);
    try {
      await abandonSubmission(token);
      setConfirmAbandon(false);
      await onAbandoned(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runSwitchToPlatform = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSwitchToPlatform();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (
    !showAgentProgress &&
    !showGateProgress &&
    !isGateFailure &&
    !platformUnavailable &&
    snapshot.selfAgentState === 'none'
  ) {
    return null;
  }

  return (
    <section className="studio-build-banner" data-testid="studio-build-banner" aria-live="polite">
      {showAgentProgress ? (
        <div className="studio-progress-row" data-testid="studio-agent-progress">
          <div className="studio-progress-head">
            <span>{t('studioShell.agentWorkLabel')}</span>
            <span>
              {totalCount > 0
                ? t('studioShell.agentWorkSteps', { done: doneCount, total: totalCount })
                : t('studioShell.progressIndeterminate')}
            </span>
          </div>
          <div
            className={`studio-track${totalCount === 0 ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-label={t('studioShell.agentWorkLabel')}
            aria-valuenow={totalCount > 0 ? doneCount : undefined}
            aria-valuemin={0}
            aria-valuemax={totalCount > 0 ? totalCount : undefined}
          >
            <div
              className="studio-fill"
              style={totalCount > 0 ? { width: `${Math.round((doneCount / totalCount) * 100)}%` } : undefined}
            />
          </div>
          {activeStepText ? (
            <p className="studio-progress-step" data-testid="studio-agent-active-step">
              {activeStepKicker ? <span className="studio-progress-kicker">{activeStepKicker}</span> : null}
              <span>{activeStepText}</span>
            </p>
          ) : null}
          {latestShot ? (
            <button
              type="button"
              className="studio-progress-shot"
              data-testid="studio-agent-latest-shot"
              onClick={onOpenMedia}
            >
              <img src={buildMediaUrl(token, latestShot)} alt="" loading="lazy" />
              <span className="studio-progress-shot-caption">
                {latestShot.label?.trim() || t('studioPanel.preview.shot')}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}

      {showGateProgress && gateBar ? (
        <div className="studio-progress-row" data-testid="studio-gate-progress">
          <div className="studio-progress-head">
            <span>
              {t('studioShell.gateCheckLabel')}: {gateBar.label}
            </span>
            <span>
              {gateBar.etaMinutes !== null
                ? t('studioShell.gateUsuallyMins', { minutes: gateBar.etaMinutes })
                : t('studioShell.progressIndeterminate')}
            </span>
          </div>
          <div
            className={`studio-track${gateBar.fraction === null ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-label={t('studioShell.gateCheckLabel')}
            aria-valuenow={gateBar.fraction !== null ? Math.round(gateBar.fraction * 100) : undefined}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="studio-fill is-gate"
              style={gateBar.fraction !== null ? { width: `${Math.round(gateBar.fraction * 100)}%` } : undefined}
            />
          </div>
        </div>
      ) : null}

      {platformUnavailable ? (
        <p className="studio-banner-note is-warning" role="status">
          {t('studioShell.platformUnavailable')}
        </p>
      ) : null}

      {isTimeout ? (
        <p className="studio-banner-note is-error" role="alert">
          {t('studioShell.buildTimedOut')}
        </p>
      ) : isCrashed ? (
        <p className="studio-banner-note is-error" role="alert">
          {t('studioShell.buildCrashed')}
        </p>
      ) : null}

      {snapshot.selfAgentState === 'connected_gate_red' ? (
        <div className="studio-banner-actions" data-testid="studio-self-gate-red">
          <button type="button" className="primary-btn" onClick={onSendErrorsToOwnAgent}>
            <PixelIcon name="wrench" size={12} /> {t('studioShell.sendErrorsToOwnAgent')}
          </button>
          {snapshot.canSwitchSelfToPlatform ? (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void runSwitchToPlatform()}>
              {t('studioShell.switchToPlatformAssistant')}
            </button>
          ) : null}
        </div>
      ) : snapshot.selfAgentState === 'quiet' || snapshot.selfAgentState === 'ended' ? (
        <div className="studio-banner-actions" data-testid="studio-self-quiet-actions">
          <span className="studio-banner-note is-warning">
            {snapshot.selfAgentState === 'quiet' ? t('studioShell.selfAgentQuiet') : t('studioShell.selfAgentEnded')}
          </span>
          {snapshot.canSwitchSelfToPlatform ? (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void runSwitchToPlatform()}>
              {t('studioShell.switchToPlatformAssistant')}
            </button>
          ) : null}
        </div>
      ) : isGateFailure ? (
        <div className="studio-banner-actions" data-testid="studio-platform-gate-red">
          <button type="button" className="primary-btn" onClick={onFixWithAssistant}>
            <PixelIcon name="sparkle" size={12} /> {t('studioShell.fixWithAssistant')}
          </button>
          {latestBuild ? (
            <StudioRetryGateButton
              status={status}
              build={latestBuild}
              head={latestBuild}
              token={token}
              onRetried={onRetried}
              onError={setError}
            />
          ) : null}
        </div>
      ) : null}

      {snapshot.abandonVariant !== 'none' ? (
        <div className="studio-abandon-bar">
          {snapshot.abandonVariant === 'trash_game' ? (
            <button type="button" className="secondary-btn is-danger" onClick={onOpenManageRemoval}>
              {t('studioShell.moveGameToTrash')}
            </button>
          ) : confirmAbandon ? (
            <div className="studio-abandon-confirm" role="alert">
              <span>
                {snapshot.abandonVariant === 'abandon_keep_live'
                  ? t('studioShell.abandonKeepLiveWarning')
                  : t('studioShell.abandonUnsluggedWarning')}
              </span>
              <button
                type="button"
                className="secondary-btn is-danger"
                disabled={busy}
                onClick={() => void runAbandon()}
              >
                {t('studioShell.abandonBuildConfirm')}
              </button>
              <button type="button" className="secondary-btn" disabled={busy} onClick={() => setConfirmAbandon(false)}>
                {t('studioPanel.overview.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="secondary-btn is-danger"
              data-testid="studio-abandon-btn"
              onClick={() => setConfirmAbandon(true)}
            >
              {t('studioShell.abandonBuild')}
            </button>
          )}
        </div>
      ) : null}

      {error ? (
        <p className="studio-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
