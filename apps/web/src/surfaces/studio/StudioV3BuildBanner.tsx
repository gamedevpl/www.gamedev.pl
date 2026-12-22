import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildBarModel } from '../../buildBarModel.js';
import { PixelIcon } from '../../PixelIcon.js';
import { abandonSubmission, type SubmissionStatus } from '../../submissionApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioRetryGateButton } from './StudioRetryGateButton.js';

export function StudioV3BuildBanner({
  game,
  status,
  token,
  snapshot,
  onSwitchToPlatform,
  onSendErrorsToOwnAgent,
  onFixWithAssistant,
  onOpenManageRemoval,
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
    <section className="studio-v3-build-banner" data-testid="studio-v3-build-banner" aria-live="polite">
      {showAgentProgress ? (
        <div className="studio-v3-progress-row" data-testid="studio-v3-agent-progress">
          <div className="studio-v3-progress-head">
            <span>{t('studioV3.agentWorkLabel')}</span>
            <span>
              {totalCount > 0
                ? t('studioV3.agentWorkSteps', { done: doneCount, total: totalCount })
                : t('studioV3.progressIndeterminate')}
            </span>
          </div>
          <div
            className={`studio-v3-track${totalCount === 0 ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-label={t('studioV3.agentWorkLabel')}
            aria-valuenow={totalCount > 0 ? doneCount : undefined}
            aria-valuemin={0}
            aria-valuemax={totalCount > 0 ? totalCount : undefined}
          >
            <div
              className="studio-v3-fill"
              style={totalCount > 0 ? { width: `${Math.round((doneCount / totalCount) * 100)}%` } : undefined}
            />
          </div>
        </div>
      ) : null}

      {showGateProgress && gateBar ? (
        <div className="studio-v3-progress-row" data-testid="studio-v3-gate-progress">
          <div className="studio-v3-progress-head">
            <span>
              {t('studioV3.gateCheckLabel')}: {gateBar.label}
            </span>
            <span>
              {gateBar.etaMinutes !== null
                ? t('studioV3.gateUsuallyMins', { minutes: gateBar.etaMinutes })
                : t('studioV3.progressIndeterminate')}
            </span>
          </div>
          <div
            className={`studio-v3-track${gateBar.fraction === null ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-label={t('studioV3.gateCheckLabel')}
            aria-valuenow={gateBar.fraction !== null ? Math.round(gateBar.fraction * 100) : undefined}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="studio-v3-fill is-gate"
              style={gateBar.fraction !== null ? { width: `${Math.round(gateBar.fraction * 100)}%` } : undefined}
            />
          </div>
        </div>
      ) : null}

      {platformUnavailable ? (
        <p className="studio-v3-banner-note is-warning" role="status">
          {t('studioV3.platformUnavailable')}
        </p>
      ) : null}

      {isTimeout ? (
        <p className="studio-v3-banner-note is-error" role="alert">
          {t('studioV3.buildTimedOut')}
        </p>
      ) : isCrashed ? (
        <p className="studio-v3-banner-note is-error" role="alert">
          {t('studioV3.buildCrashed')}
        </p>
      ) : null}

      {snapshot.selfAgentState === 'connected_gate_red' ? (
        <div className="studio-v3-banner-actions" data-testid="studio-v3-self-gate-red">
          <button type="button" className="primary-btn" onClick={onSendErrorsToOwnAgent}>
            <PixelIcon name="wrench" size={12} /> {t('studioV3.sendErrorsToOwnAgent')}
          </button>
          {snapshot.canSwitchSelfToPlatform ? (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void onSwitchToPlatform()}>
              {t('studioV3.switchToPlatformAssistant')}
            </button>
          ) : null}
        </div>
      ) : snapshot.selfAgentState === 'quiet' || snapshot.selfAgentState === 'ended' ? (
        <div className="studio-v3-banner-actions" data-testid="studio-v3-self-quiet-actions">
          <span className="studio-v3-banner-note is-warning">
            {snapshot.selfAgentState === 'quiet' ? t('studioV3.selfAgentQuiet') : t('studioV3.selfAgentEnded')}
          </span>
          {snapshot.canSwitchSelfToPlatform ? (
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => void onSwitchToPlatform()}>
              {t('studioV3.switchToPlatformAssistant')}
            </button>
          ) : null}
        </div>
      ) : isGateFailure ? (
        <div className="studio-v3-banner-actions" data-testid="studio-v3-platform-gate-red">
          <button type="button" className="primary-btn" onClick={onFixWithAssistant}>
            <PixelIcon name="sparkle" size={12} /> {t('studioV3.fixWithAssistant')}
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
        <div className="studio-v3-abandon-bar">
          {snapshot.abandonVariant === 'trash_game' ? (
            <button type="button" className="secondary-btn is-danger" onClick={onOpenManageRemoval}>
              {t('studioV3.moveGameToTrash')}
            </button>
          ) : confirmAbandon ? (
            <div className="studio-v3-abandon-confirm" role="alert">
              <span>
                {snapshot.abandonVariant === 'abandon_keep_live'
                  ? t('studioV3.abandonKeepLiveWarning')
                  : t('studioV3.abandonUnsluggedWarning')}
              </span>
              <button
                type="button"
                className="secondary-btn is-danger"
                disabled={busy}
                onClick={() => void runAbandon()}
              >
                {t('studioV3.abandonBuildConfirm')}
              </button>
              <button type="button" className="secondary-btn" disabled={busy} onClick={() => setConfirmAbandon(false)}>
                {t('studioPanel.overview.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="secondary-btn is-danger"
              data-testid="studio-v3-abandon-btn"
              onClick={() => setConfirmAbandon(true)}
            >
              {t('studioV3.abandonBuild')}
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
