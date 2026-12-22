import { useTranslation } from 'react-i18next';
import type { CatalogOrientation } from '@gamedevpl/contract';
import { GameTheater } from '../../GameTheater.js';
import type { StudioPublishSnapshot, StudioSubmitTarget } from './studioPublishState.js';
import { StudioSubmitConfirmDialog } from './StudioSubmitConfirmDialog.js';
import { StudioSaveGuardDialog, type SaveGuardState } from './StudioSaveGuardDialog.js';

export function StudioShellDialogs({
  title,
  snapshot,
  submitConfirmOpen,
  submitTarget,
  submitTag,
  submitChanges,
  submitBusy,
  submitWaiting,
  submitError,
  onConfirmSubmit,
  onCloseSubmit,
  saveGuard,
  onStay,
  onLeaveWithoutSaving,
  onRetry,
  onLoadLatest,
  onKeepMine,
  theaterOpen,
  publicPlaySlug,
  stageRawHtml,
  stageOrientation,
  onCloseTheater,
}: {
  title: string;
  snapshot: StudioPublishSnapshot;
  submitConfirmOpen: boolean;
  submitTarget?: StudioSubmitTarget;
  submitTag?: string | null;
  submitChanges?: string[];
  submitBusy: boolean;
  submitWaiting?: string | null;
  submitError: string | null;
  onConfirmSubmit: () => void;
  onCloseSubmit: () => void;
  saveGuard: SaveGuardState;
  onStay: () => void;
  onLeaveWithoutSaving: () => void;
  onRetry: () => void;
  onLoadLatest: () => void;
  onKeepMine: () => void;
  theaterOpen: boolean;
  publicPlaySlug?: string;
  stageRawHtml: string | null;
  stageOrientation?: CatalogOrientation;
  onCloseTheater: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <StudioSubmitConfirmDialog
        isOpen={submitConfirmOpen}
        gameTitle={title}
        target={submitTarget ?? snapshot.submitTarget}
        tag={submitTag !== undefined ? submitTag : snapshot.draftTag}
        changes={submitChanges}
        busy={submitBusy}
        waiting={submitWaiting}
        error={submitError}
        onConfirm={onConfirmSubmit}
        onClose={onCloseSubmit}
      />
      <StudioSaveGuardDialog
        state={saveGuard}
        onStay={onStay}
        onLeaveWithoutSaving={onLeaveWithoutSaving}
        onRetry={onRetry}
        onLoadLatest={onLoadLatest}
        onKeepMine={onKeepMine}
      />
      {theaterOpen && (publicPlaySlug || stageRawHtml) ? (
        <GameTheater
          title={title}
          badge={
            publicPlaySlug
              ? { icon: 'gamepad', label: t('catalog.playingBadge', { defaultValue: 'Playing' }) }
              : { icon: 'wrench', label: t('statusView.draftBadge') }
          }
          source={publicPlaySlug ? { slug: publicPlaySlug } : { html: stageRawHtml! }}
          orientation={stageOrientation}
          onExit={onCloseTheater}
        />
      ) : null}
    </>
  );
}
