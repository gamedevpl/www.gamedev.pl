import { useTranslation } from 'react-i18next';
import { ContributionsSetting } from '../../ContributionsSetting.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { AutonomySetting } from './AutonomySetting.js';
import { DraftShareControl } from './DraftShareControl.js';
import { DreamsSetting } from './DreamsSetting.js';
import { StudioRemovalActions } from './StudioRemovalActions.js';

export function StudioManageSettings({
  game,
  publishedJob,
  catalogLive,
  canRemove,
  canShare,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
}: {
  game: StudioShelfGame;
  publishedJob: boolean;
  catalogLive: boolean;
  canRemove: boolean;
  canShare: boolean;
  onDraftSharedChange?: (shared: boolean) => void;
  onUnpublished: () => void;
  onRemoved: (token: string) => void | Promise<void>;
}) {
  const { t } = useTranslation();
  const { slug } = game;

  return (
    <div className="studio-manage-stack studio-manage-settings">
      {canShare ? (
        <div className="studio-manage-card" data-testid="studio-manage-share">
          <DraftShareControl game={game} compact live={catalogLive} onSharedChange={onDraftSharedChange} />
        </div>
      ) : null}
      {slug && catalogLive ? (
        <div className="studio-manage-card">
          <AutonomySetting slug={slug} />
        </div>
      ) : null}
      {slug ? (
        <div className="studio-manage-card">
          <DreamsSetting slug={slug} />
        </div>
      ) : null}
      {slug && catalogLive ? (
        <div className="studio-manage-card">
          <ContributionsSetting slug={slug} />
        </div>
      ) : null}
      {canRemove ? (
        <section
          className="studio-manage-caution"
          data-testid="studio-manage-caution"
          aria-label={t('studioManage.cautionTitle')}
        >
          <h4 className="studio-manage-caution-title">{t('studioManage.cautionTitle')}</h4>
          <StudioRemovalActions
            key={JSON.stringify([game.token, publishedJob, catalogLive])}
            game={game}
            publishedJob={publishedJob}
            catalogLive={catalogLive}
            onUnpublished={onUnpublished}
            onRemoved={onRemoved}
          />
        </section>
      ) : null}
    </div>
  );
}
