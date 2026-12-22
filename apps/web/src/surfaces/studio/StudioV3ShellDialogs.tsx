import { useTranslation } from 'react-i18next';
import type { CatalogOrientation } from '@gamedevpl/contract';
import { GameTheater } from '../../GameTheater.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioSubmitConfirmDialog } from './StudioSubmitConfirmDialog.js';
import { StudioV3SaveGuardDialog, type SaveGuardState } from './StudioV3SaveGuardDialog.js';

export function StudioV3ShellDialogs({
  title,
  snapshot,
  submitConfirmOpen,
  submitBusy,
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
  submitBusy: boolean;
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
        target={snapshot.submitTarget}
        tag={snapshot.draftTag}
        busy={submitBusy}
        error={submitError}
        onConfirm={onConfirmSubmit}
        onClose={onCloseSubmit}
      />
      <StudioV3SaveGuardDialog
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
