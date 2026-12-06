import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelIcon } from '../../PixelIcon.js';
import { retrySubmissionGate } from '../../retryGateApi.js';
import type { RecentBuild, SubmissionStatus } from '../../submissionApi.js';

function canRetryCrashedBuild(
  status: SubmissionStatus,
  build: RecentBuild,
  head: RecentBuild | undefined,
  token: string | undefined,
): boolean {
  if (!token) return false;
  if (build.jobId !== status.jobId) return false;
  if (build.version !== head?.version) return false;
  return build.verdict === 'red' && (build.status === 'crashed' || build.status === 'timed_out');
}

export function StudioRetryGateButton({
  status,
  build,
  head,
  token,
  onRetried,
  onError,
}: {
  status: SubmissionStatus;
  build: RecentBuild;
  head: RecentBuild | undefined;
  token: string | undefined;
  onRetried?: () => void;
  onError?: (message: string | null) => void;
}) {
  const { t } = useTranslation();
  const [retrying, setRetrying] = useState(false);

  if (!canRetryCrashedBuild(status, build, head, token) || !token) return null;

  const handleClick = async () => {
    setRetrying(true);
    onError?.(null);
    try {
      await retrySubmissionGate(token, build.version);
      onRetried?.();
    } catch (error) {
      onError?.(error instanceof Error ? error.message : String(error));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <button
      type="button"
      className="studio-build-action-btn is-retry"
      data-testid="retry-gate-btn"
      disabled={retrying}
      onClick={() => void handleClick()}
    >
      <PixelIcon name="bolt" size={12} />
      <span>
        {retrying ? t('studioPanel.buildHistory.retryingGate') : t('studioPanel.buildHistory.retryGateAction')}
      </span>
    </button>
  );
}
