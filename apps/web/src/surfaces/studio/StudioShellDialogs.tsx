import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogOrientation } from '@gamedevpl/contract';
import { GameTheater } from '../../GameTheater.js';
import { StudioSaveGuardDialog, type SaveGuardState } from './StudioSaveGuardDialog.js';

export function StudioShellDialogs({
  title,
  publishNode,
  saveGuard,
  onStay,
  onLeaveWithoutSaving,
  onRetry,
  onLoadLatest,
  onKeepMine,
  theaterOpen,
  publicPlaySlug,
  stageOrientation,
  onCloseTheater,
}: {
  title: string;
  publishNode: ReactNode;
  saveGuard: SaveGuardState;
  onStay: () => void;
  onLeaveWithoutSaving: () => void;
  onRetry: () => void;
  onLoadLatest: () => void;
  onKeepMine: () => void;
  theaterOpen: boolean;
  publicPlaySlug?: string;
  stageOrientation?: CatalogOrientation;
  onCloseTheater: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {publishNode}
      <StudioSaveGuardDialog
        state={saveGuard}
        onStay={onStay}
        onLeaveWithoutSaving={onLeaveWithoutSaving}
        onRetry={onRetry}
        onLoadLatest={onLoadLatest}
        onKeepMine={onKeepMine}
      />
      {theaterOpen && publicPlaySlug ? (
        <GameTheater
          title={title}
          badge={{ icon: 'gamepad', label: t('catalog.playingBadge', { defaultValue: 'Playing' }) }}
          source={{ slug: publicPlaySlug }}
          orientation={stageOrientation}
          onExit={onCloseTheater}
        />
      ) : null}
    </>
  );
}
