import type { KeyboardEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { StudioIcon } from './StudioIcon.js';
import { StudioMenuBadge } from './StudioMenuBadge.js';
import type { StudioMenuSignals } from './studioMenuSignals.js';
import { studioModeItems } from './studioModes.js';
import type { StudioNextStep, StudioStatusAction } from './studioNextStep.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioSearchButton } from './StudioSearchButton.js';
import { StudioStatusPill } from './StudioStatusPill.js';
import { useAskOwnerToSubmit } from './useAskOwnerToSubmit.js';
import './studio-bar.css';

function useStatusText(snapshot: StudioPublishSnapshot, step: StudioNextStep): string {
  const { t } = useTranslation();
  if (step.id === 'agent_asks') return t('studioPanel.shelf.status.asks');
  if (step.id === 'preview_gate' && !snapshot.catalogLive) return t('studioUi.panel.title.preview_gate');
  switch (snapshot.kind) {
    case 'publishing':
      return t('studioShell.statusPublishing');
    case 'awaiting_operator':
      return t('studioShell.statusAwaitingOperator');
    case 'full_gate_running':
      return t('studioShell.statusGateRunning');
    case 'preview_green':
      return t('studioUi.header.draftReady');
    case 'live_and_draft':
      return t('studioUi.header.liveAndDraft');
    case 'published':
      return t('studioUi.state.live');
    case 'needs_changes':
      return t('studioShell.statusNeedsChanges');
    case 'building':
      return t('studioUi.header.building');
    default:
      return t('studioUi.state.draft');
  }
}

export function StudioHeader({
  title,
  slug,
  hasSlug,
  canCode,
  hasStats,
  isOwner,
  mode,
  signals,
  onModeChange,
  snapshot,
  nextStep,
  onStatusAction,
  // Something the public version does not have yet.
  hasNews,
  submitBusy,
  onPublish,
  onOpenGamePage,
  shareSlot,
  onSearch,
  onBack,
  isCompact,
}: {
  title: string;
  slug?: string;
  hasSlug: boolean;
  canCode: boolean;
  hasStats: boolean;
  isOwner: boolean;
  mode: StudioMode;
  signals: StudioMenuSignals['modes'];
  onModeChange: (next: StudioMode) => void;
  snapshot: StudioPublishSnapshot;
  nextStep: StudioNextStep;
  onStatusAction: (action: StudioStatusAction) => void;
  hasNews: boolean;
  submitBusy: boolean;
  onPublish: () => void;
  onOpenGamePage: () => void;
  shareSlot: ReactNode;
  onSearch: () => void;
  onBack: () => void;
  isCompact: boolean;
}) {
  const { t } = useTranslation();
  const modeItems = studioModeItems({ hasSlug, canCode, hasStats });
  const statusText = useStatusText(snapshot, nextStep);
  const askOwner = useAskOwnerToSubmit(slug);
  const askBusy = askOwner.state === 'sending' || askOwner.state === 'sent';
  const askLabel = t(`studioShell.askOwner.${askOwner.state}`);

  const handleModeKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const available = modeItems.filter((item) => item.available).map((item) => item.mode);
    const index = available.indexOf(mode);
    if (index < 0) return;
    const last = available.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % available.length
        : event.key === 'ArrowLeft'
          ? (index + last) % available.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    onModeChange(available[next]!);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="studio-mode-${available[next]}"]`)?.focus();
  };

  return (
    <header className="studio-bar" data-testid="studio-header">
      <div className="studio-bar-left">
        {isCompact ? (
          <button
            type="button"
            className="studio-icon-btn studio-back"
            aria-label={t('studioUi.rail.all')}
            data-testid="studio-back"
            onClick={onBack}
          >
            <StudioIcon name="arrowLeft" size={22} />
          </button>
        ) : null}
        <div className="studio-game-id">
          <h1 className="studio-game-title" title={title}>
            {title}
          </h1>
          <StudioStatusPill
            tone={snapshot.tone}
            label={isOwner ? statusText : `${statusText} · ${t('studioShell.roleEditorShort')}`}
            step={nextStep}
            actionDisabled={nextStep.action === 'ask_owner' && askBusy}
            actionLabel={nextStep.action === 'ask_owner' ? askLabel : undefined}
            onAction={(action) => (action === 'ask_owner' ? void askOwner.ask() : onStatusAction(action))}
          />
        </div>
      </div>

      {!isCompact ? (
        <nav
          className="studio-modes"
          role="tablist"
          aria-label={t('studioShell.modesAria')}
          onKeyDown={handleModeKeyDown}
        >
          {modeItems.map((item) => (
            <button
              key={item.mode}
              type="button"
              role="tab"
              aria-selected={mode === item.mode}
              tabIndex={mode === item.mode ? 0 : -1}
              disabled={!item.available}
              title={item.available ? signals[item.mode]?.text : t('studioShell.editAvailableAfterFirstBuild')}
              className={`studio-mode-btn${mode === item.mode ? ' is-active' : ''}`}
              data-testid={`studio-mode-${item.mode}`}
              onClick={() => onModeChange(item.mode)}
            >
              {t(item.labelKey)}
              <StudioMenuBadge signal={signals[item.mode]} />
            </button>
          ))}
        </nav>
      ) : null}

      <div className="studio-bar-right">
        {isCompact ? null : <StudioSearchButton onSearch={onSearch} />}
        {shareSlot}
        {nextStep.action === 'ask_owner' ? (
          <button
            type="button"
            className="studio-cta"
            disabled={askBusy}
            data-testid="studio-ask-owner-btn"
            onClick={() => void askOwner.ask()}
          >
            {isCompact && askOwner.state === 'idle' ? t('studioShell.askOwner.short') : askLabel}
          </button>
        ) : !isOwner ? (
          <span className="studio-owner-publishes" data-testid="studio-owner-publishes">
            {t('studioShell.ownerPublishes')}
          </span>
        ) : hasNews ? (
          <button
            type="button"
            className="studio-cta"
            disabled={submitBusy}
            data-testid="studio-submit-btn"
            onClick={onPublish}
          >
            {t('studioUi.header.publish')}
          </button>
        ) : (
          <button type="button" className="studio-cta" data-testid="studio-game-page-btn" onClick={onOpenGamePage}>
            {t('studioUi.header.gamePage')}
          </button>
        )}
      </div>
    </header>
  );
}
