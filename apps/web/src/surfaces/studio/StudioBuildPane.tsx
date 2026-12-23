import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioAgentPanel } from './StudioAgentPanel.js';
import { StudioBuildBanner } from './StudioBuildBanner.js';
import { StudioIcon } from './StudioIcon.js';
import { canOpenAgentPanel } from './studioManageTabs.js';
import type { StudioNextStep } from './studioNextStep.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { StudioReviewSlot } from './StudioReviewSlot.js';
import { pokeStudioStatus } from './studioStatusStore.js';

// Build's side panel: chat or own agent; the chat stays mounted.
export function StudioBuildPane({
  game,
  status,
  token,
  snapshot,
  nextStep,
  accepted,
  hidden,
  agentOpen,
  onAgentOpenChange,
  collapseToggle,
  threadNode,
  onPublish,
  onUndoAccept,
  onSwitchToPlatform,
  onPrefillChat,
  onAbandoned,
}: {
  game: StudioShelfGame;
  status: SubmissionStatus | null;
  token: string;
  snapshot: StudioPublishSnapshot;
  nextStep: StudioNextStep;
  // The newest version was played and kept.
  accepted: boolean;
  hidden: boolean;
  agentOpen: boolean;
  onAgentOpenChange: (open: boolean) => void;
  collapseToggle: ReactNode;
  threadNode: ReactNode;
  onPublish: () => void;
  onUndoAccept: () => void;
  onSwitchToPlatform: () => Promise<void>;
  onPrefillChat: (text: string) => void;
  onAbandoned: (token: string) => void | Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const showAgent = agentOpen && canOpenAgentPanel(game);
  const kept = accepted && nextStep.id === 'submit';
  const kicker = showAgent
    ? null
    : kept
      ? t('studioUi.panel.kept')
      : t(`studioUi.panel.waiting.${status ? nextStep.waitingOn : 'nobody'}`);
  const heading = showAgent
    ? t('studioShell.agentPanel.title')
    : status
      ? t(`studioUi.panel.title.${kept ? 'kept' : nextStep.id}`)
      : game.title;

  return (
    <aside className="studio-side-panel" aria-label={heading} hidden={hidden}>
      <header className="studio-side-head">
        <div className="studio-side-heading">
          {kicker ? (
            <span
              className={!kept && status && nextStep.waitingOn === 'you' ? 'studio-your-turn' : 'studio-side-kicker'}
            >
              {kicker}
            </span>
          ) : null}
          <h2 className="studio-side-title" data-testid="studio-side-title">
            {heading}
          </h2>
        </div>
        <div className="studio-side-head-actions">
          {canOpenAgentPanel(game) ? (
            <button
              type="button"
              className="studio-icon-btn"
              aria-pressed={showAgent}
              aria-label={t(showAgent ? 'studioShell.agentPanel.back' : 'studioShell.agentPanel.open')}
              title={t(showAgent ? 'studioShell.agentPanel.back' : 'studioShell.agentPanel.open')}
              data-testid="studio-agent-toggle"
              onClick={() => onAgentOpenChange(!showAgent)}
            >
              <StudioIcon name={showAgent ? 'chat' : 'link'} size={20} />
            </button>
          ) : null}
          {collapseToggle}
        </div>
      </header>
      {showAgent ? (
        <StudioAgentPanel
          key={token}
          game={game}
          mediaToken={token}
          onSwitchToPlatform={onSwitchToPlatform}
          onBackToChat={() => onAgentOpenChange(false)}
        />
      ) : (
        <StudioBuildBanner
          game={game}
          status={status}
          token={token}
          snapshot={snapshot}
          onSwitchToPlatform={onSwitchToPlatform}
          onSendErrorsToOwnAgent={() => onPrefillChat(t('studioShell.sendErrorsPrompt'))}
          onFixWithAssistant={() => onPrefillChat(t('studioShell.fixGatePrompt'))}
          onAbandoned={onAbandoned}
          onRetried={() => pokeStudioStatus(token, i18n.language)}
        />
      )}
      <div className="studio-side-body" hidden={showAgent}>
        {threadNode}
      </div>
      <StudioReviewSlot />
      {kept && !showAgent ? (
        <div className="studio-side-kept" data-testid="studio-side-kept">
          <button type="button" className="studio-cta is-main" onClick={onPublish}>
            {t('studioUi.panel.prepare')}
          </button>
          <button type="button" className="studio-cta is-muted" onClick={onUndoAccept}>
            {t('studioUi.panel.changeMind')}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
