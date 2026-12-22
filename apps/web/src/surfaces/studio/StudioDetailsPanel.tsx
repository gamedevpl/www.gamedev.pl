import type { StudioDetailsPane } from '@gamedevpl/contract';
import type { GameHealth } from '../../healthApi.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioManagePanel } from './StudioManagePanel.js';
import { legacyPaneForManageTab, manageTabForLegacyPane } from './studioManageTabs.js';

export type DetailsPaneId = StudioDetailsPane;

// Delegates legacy DetailsPanel callers to the 5-tab Manage view.
export function DetailsPanel({
  game,
  mediaToken,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  pane,
  onPaneChange,
  onClose,
  onDaysChange,
  onOpenPlaytest,
  onSelectPreviewVersion,
  activePreviewVersion,
  playingVersion,
  onReverted,
  onSwitchToPlatform,
  onPlay,
  onNavigate,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
  onLeftGame,
}: {
  game: StudioShelfGame;
  mediaToken?: string;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  pane: DetailsPaneId;
  onPaneChange: (pane: DetailsPaneId) => void;
  onClose: () => void;
  onDaysChange: (days: number) => void;
  onOpenPlaytest: () => void;
  onSelectPreviewVersion?: (version: string | null) => void;
  activePreviewVersion?: string | null;
  playingVersion?: string | null;
  onReverted?: (result: { version: string; token?: string; roundOpened?: number }) => void;
  onSwitchToPlatform: () => Promise<void>;
  onPlay: () => void;
  onNavigate?: (path: string) => void;
  onDraftSharedChange: (shared: boolean) => void;
  onUnpublished: () => void;
  onRemoved: (token: string) => void | Promise<void>;
  onLeftGame?: () => void;
}) {
  return (
    <div className="studio-rail-shell" data-testid="studio-rail-shell">
      <StudioManagePanel
        game={game}
        mediaToken={mediaToken}
        health={health}
        days={days}
        healthDays={healthDays}
        truncated={truncated}
        scorecard={scorecard}
        activeTab={manageTabForLegacyPane(pane)}
        onTabChange={(next) => onPaneChange(legacyPaneForManageTab(next))}
        onClose={onClose}
        onDaysChange={onDaysChange}
        onOpenPlaytest={onOpenPlaytest}
        onSelectPreviewVersion={onSelectPreviewVersion}
        activePreviewVersion={activePreviewVersion}
        playingVersion={playingVersion}
        onReverted={onReverted}
        onSwitchToPlatform={onSwitchToPlatform}
        onPlay={onPlay}
        onNavigate={onNavigate}
        onDraftSharedChange={onDraftSharedChange}
        onUnpublished={onUnpublished}
        onRemoved={onRemoved}
        onLeftGame={onLeftGame}
      />
    </div>
  );
}
