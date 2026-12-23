import { useTranslation } from 'react-i18next';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { StudioIcon } from './StudioIcon.js';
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
  onInvite,
  iconOnly = false,
}: {
  activeGame: StudioShelfGame;
  shareContainerRef: MutableRefObject<HTMLDivElement | null>;
  shareMenuOpen: boolean;
  setShareMenuOpen: Dispatch<SetStateAction<boolean>>;
  shareTitle: string;
  shareIsLive: boolean;
  setGames: Dispatch<SetStateAction<StudioGame[]>>;
  onInvite?: () => void;
  iconOnly?: boolean;
}) {
  const { t } = useTranslation();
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
        <span className="studio-head-action-icon">
          <StudioIcon name="share" size={20} />
        </span>
        <span className="studio-head-action-label">{t('studioUi.header.share')}</span>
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
          {onInvite ? (
            <button type="button" className="studio-cta is-quiet studio-head-share-invite" onClick={onInvite}>
              {t('studioUi.header.invite')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
