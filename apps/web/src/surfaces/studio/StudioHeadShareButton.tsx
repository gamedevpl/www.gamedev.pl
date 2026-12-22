import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { PixelIcon } from '../../PixelIcon.js';
import type { StudioGame } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { DraftShareControl } from './DraftShareControl.js';

export function StudioHeadShareButton({
  activeGame,
  shareContainerRef,
  shareMenuOpen,
  setShareMenuOpen,
  shareTitle,
  shareIsLive,
  setGames,
  iconOnly = false,
}: {
  activeGame: StudioShelfGame;
  shareContainerRef: MutableRefObject<HTMLDivElement | null>;
  shareMenuOpen: boolean;
  setShareMenuOpen: Dispatch<SetStateAction<boolean>>;
  shareTitle: string;
  shareIsLive: boolean;
  setGames: Dispatch<SetStateAction<StudioGame[]>>;
  iconOnly?: boolean;
}) {
  return (
    <div className="studio-head-share" ref={shareContainerRef}>
      <button
        type="button"
        className={`studio-head-action${iconOnly ? ' is-icon-only' : ''}${shareMenuOpen ? ' is-active' : ''}`}
        aria-pressed={shareMenuOpen}
        aria-expanded={shareMenuOpen}
        aria-label={shareTitle}
        title={shareTitle}
        data-testid="studio-head-share"
        onClick={() => setShareMenuOpen((open) => !open)}
      >
        <PixelIcon name="share" size={iconOnly ? 14 : 13} />{' '}
        <span className="studio-head-action-label">{shareTitle}</span>
      </button>
      {shareMenuOpen ? (
        <div className="studio-head-share-popover" role="dialog" aria-label={shareTitle}>
          <DraftShareControl
            game={activeGame}
            compact
            live={shareIsLive}
            onSharedChange={(shared) =>
              setGames((prev) =>
                prev.map((game) => (game.token === activeGame.token ? { ...game, draftShared: shared } : game)),
              )
            }
          />
        </div>
      ) : null}
    </div>
  );
}
