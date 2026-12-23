import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import type { StudioNextStep, StudioStatusAction } from './studioNextStep.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioPublishView } from './StudioPublishView.js';
import { versionNumber } from './studioVersions.js';
import type { useStudioSubmitConfirm } from './useStudioSubmitConfirm.js';

// Turns shell state into one page: what goes, what is missing.
export function StudioShellPublish({
  game,
  status,
  snapshot,
  nextStep,
  cover,
  editorMode,
  editorBlocker,
  played,
  submitEnabled,
  submit,
  onStatusAction,
  onPlay,
  onEditPage,
}: {
  game: StudioShelfGame;
  status: SubmissionStatus | null;
  snapshot: StudioPublishSnapshot;
  nextStep: StudioNextStep;
  cover?: string;
  editorMode: boolean;
  editorBlocker: string | null;
  played: boolean;
  submitEnabled: boolean;
  submit: ReturnType<typeof useStudioSubmitConfirm>;
  onStatusAction: (action: StudioStatusAction) => void;
  onPlay: () => void;
  onEditPage: () => void;
}) {
  const { t } = useTranslation();
  const { submitConfirm, closeSubmitConfirm } = submit;
  const newsSincePublic = useMemo(() => {
    const builds = status?.recentBuilds ?? [];
    const publicAt = builds.findIndex((build) => build.version === game.publishedVersion);
    return builds
      .slice(0, publicAt < 0 ? undefined : publicAt)
      .flatMap((build) => (build.summary && build.verdict !== 'red' ? [build.summary] : []));
  }, [status?.recentBuilds, game.publishedVersion]);
  const leave = (run: () => void) => () => {
    closeSubmitConfirm();
    run();
  };

  const { action } = nextStep;
  const fix = snapshot.needsHandle
    ? { label: t('avatarMenu.claimHandle'), run: () => openAccountSettings('profile') }
    : editorMode || !action || action === 'submit' || action === 'ask_owner'
      ? undefined
      : { label: t(`studioShell.nextStep.action.${action}`), run: leave(() => onStatusAction(action)) };
  const blocker = submitEnabled
    ? null
    : snapshot.needsHandle
      ? t('studioUi.publish.needsHandle')
      : editorMode
        ? (editorBlocker ?? t('studioUi.publish.noEdits'))
        : t(`studioShell.nextStep.text.${nextStep.id}`);

  return (
    <StudioPublishView
      isOpen={Boolean(submitConfirm)}
      gameTitle={game.title}
      cover={cover}
      target={submitConfirm?.target ?? snapshot.submitTarget}
      tag={submitConfirm?.tag}
      number={editorMode ? null : versionNumber(status, status?.recentBuilds?.[0]?.version)}
      changes={submitConfirm?.changes.length ? submitConfirm.changes : editorMode ? [] : newsSincePublic}
      blocker={blocker}
      needsHandle={snapshot.needsHandle}
      nextStep={nextStep}
      played={played}
      busy={submit.submitBusy}
      waiting={submit.submitWaiting}
      error={submit.submitError}
      sent={submit.submitSent}
      onPlay={leave(onPlay)}
      onEditPage={game.slug ? leave(onEditPage) : undefined}
      fix={fix}
      onConfirm={() => void submit.confirmSubmit()}
      onClose={closeSubmitConfirm}
    />
  );
}
