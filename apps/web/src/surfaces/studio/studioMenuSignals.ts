import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { GameHealth, StudioMode } from '@gamedevpl/contract';
import { usePendingReviews } from '../../pendingReviews.js';
import { isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import type { StudioManageTab } from './studioManageTabs.js';
import type { StudioNextStep } from './studioNextStep.js';

// One matter behind a menu item; no count shows a plain dot.
export type StudioMenuSignal = { text: string; count?: number };

export type StudioMenuSignals = {
  modes: Partial<Record<StudioMode, StudioMenuSignal>>;
  manage: Partial<Record<StudioManageTab, StudioMenuSignal>>;
};

// One stray error is noise; every tenth session is not.
const MIN_ERRORS = 5;
const MIN_ERROR_SHARE = 0.1;

export function playersHitErrors(health: Pick<GameHealth, 'errors' | 'sessions'> | null): boolean {
  return Boolean(health && health.errors >= MIN_ERRORS && health.errors >= health.sessions * MIN_ERROR_SHARE);
}

// Signals only what the creator can act on now.
export function useStudioMenuSignals({
  game,
  nextStep,
  accepted,
  health,
}: {
  game: StudioShelfGame;
  nextStep: StudioNextStep;
  // The creator already said the newest version stays.
  accepted: boolean;
  health: GameHealth | null;
}): StudioMenuSignals {
  const { t } = useTranslation();
  const pendingReviews = usePendingReviews();
  const stepId = nextStep.id;
  const myMove = nextStep.waitingOn === 'you' && stepId !== 'empty' && !(stepId === 'submit' && accepted);
  const live = isStudioGameShelfLive(game) && Boolean(game.slug) && game.lastKnownStatus !== 'abandoned';
  const proposals = (live && game.viewerRole !== 'editor' && pendingReviews.get(game.slug!)) || 0;
  const errors = live && playersHitErrors(health) ? health!.errors : 0;

  return useMemo(() => {
    const manage: StudioMenuSignals['manage'] = {};
    if (proposals) manage.overview = { text: t('studioUi.signals.proposals', { count: proposals }), count: proposals };
    if (errors) manage.stats = { text: t('studioUi.signals.errors', { count: errors }) };
    const reasons = Object.values(manage).map((signal) => signal.text);
    return {
      modes: {
        ...(myMove ? { build: { text: t(`studioShell.nextStep.text.${stepId}`) } } : {}),
        ...(reasons.length > 0 ? { manage: { text: reasons.join(' '), count: proposals || undefined } } : {}),
      },
      manage,
    };
  }, [t, myMove, stepId, proposals, errors]);
}
