import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioManageTab } from '../../core/router.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioAgentPanel } from './StudioAgentPanel.js';
import { StudioBuildBanner } from './StudioBuildBanner.js';
import { canOpenAgentPanel } from './studioManageTabs.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import { pokeStudioStatus } from './studioStatusStore.js';

// Build's side panel: chat or own agent; the chat stays mounted.
export function StudioBuildPane({
  game,
  status,
  token,
  snapshot,
  title,
  hidden,
  agentOpen,
  onAgentOpenChange,
  collapseToggle,
  threadNode,
  onSwitchToPlatform,
  onPrefillChat,
  onOpenManageTab,
  onAbandoned,
}: {
  game: StudioShelfGame;
  status: SubmissionStatus | null;
  token: string;
  snapshot: StudioPublishSnapshot;
  title: string;
  hidden: boolean;
  agentOpen: boolean;
  onAgentOpenChange: (open: boolean) => void;
  collapseToggle: ReactNode;
  threadNode: ReactNode;
  onSwitchToPlatform: () => Promise<void>;
  onPrefillChat: (text: string) => void;
  onOpenManageTab: (tab: StudioManageTab) => void;
  onAbandoned: (token: string) => void | Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const showAgent = agentOpen && canOpenAgentPanel(game);
  const heading = showAgent ? t('studioShell.agentPanel.title') : title;

  return (
    <aside className="studio-side-panel" aria-label={heading} hidden={hidden}>
      <header className="studio-side-head">
        <h3 className="studio-side-title" data-testid="studio-side-title">
          {heading}
        </h3>
        <div className="studio-side-head-actions">
          {canOpenAgentPanel(game) ? (
            <button
              type="button"
              className="studio-agent-toggle"
              data-testid="studio-agent-toggle"
              onClick={() => onAgentOpenChange(!showAgent)}
            >
              <PixelIcon name={showAgent ? 'undo' : 'code'} size={12} />
              {t(showAgent ? 'studioShell.agentPanel.back' : 'studioShell.agentPanel.open')}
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
          onOpenManageRemoval={() => onOpenManageTab('settings')}
          onOpenMedia={() => onOpenManageTab('versions')}
          onAbandoned={onAbandoned}
          onRetried={() => pokeStudioStatus(token, i18n.language)}
        />
      )}
      <div className="studio-side-body" hidden={showAgent}>
        {threadNode}
      </div>
    </aside>
  );
}
