import { useTranslation } from 'react-i18next';
import { formatBuildTag } from '../../buildBarModel.js';
import { ContributionsSetting } from '../../ContributionsSetting.js';
import type { GameHealth } from '../../healthApi.js';
import { PixelIcon } from '../../PixelIcon.js';
import { formatRelativeTime } from '../../relativeTime.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { ProposalReviewPanel } from '../review/ProposalReviewPanel.js';
import { AutonomySetting } from './AutonomySetting.js';
import { DraftShareControl } from './DraftShareControl.js';
import { DreamsSetting } from './DreamsSetting.js';
import { StudioManageStatsCard } from './StudioManageStatsCard.js';
import { StudioRemovalActions } from './StudioRemovalActions.js';
import { SuggestedImprovements } from './StudioSuggestions.js';

export function StudioManageOverview({
  game,
  isOwner,
  publishedJob,
  catalogLive,
  showBuild,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  onDaysChange,
  onPlay,
  onOpenPlaytest,
  onOpenVersions,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
}: {
  game: StudioShelfGame;
  isOwner: boolean;
  publishedJob: boolean;
  catalogLive: boolean;
  showBuild: boolean;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
  onPlay: () => void;
  onOpenPlaytest: () => void;
  onOpenVersions: () => void;
  onDraftSharedChange: (shared: boolean) => void;
  onUnpublished: () => void;
  onRemoved: (token: string) => void | Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const publishedAt = game.publishedAt ?? game.livePublishedAt;
  const pubTag = formatBuildTag(game.publishedVersion);

  return (
    <div className="studio-manage-overview">
      <div className="studio-manage-cards">
        <section className="studio-manage-card" aria-label={t('studioPanel.overview.status')}>
          <div className="studio-manage-card-head">
            <h4 className="studio-manage-card-title">{t('studioManage.statusTitle')}</h4>
            <span className={`studio-manage-pill${catalogLive ? ' is-live' : ''}`}>
              {catalogLive
                ? pubTag
                  ? t('studioManage.publishedWithTag', { tag: pubTag })
                  : t('studioManage.publishedNoTag')
                : t('studioManage.draftStatus')}
            </span>
          </div>

          {!isOwner ? (
            <p className="studio-manage-role-note" data-testid="studio-manage-editor-notice">
              <strong>{t('studioShell.roleEditor')}</strong> · {t('studioShell.ownerPublishes')}
            </p>
          ) : null}

          <dl className="studio-manage-meta-list">
            <div>
              <dt>{t('studioPanel.overview.created')}</dt>
              <dd>{formatRelativeTime(Date.parse(game.createdAt), i18n.language)}</dd>
            </div>
            {publishedAt ? (
              <div>
                <dt>{t('studioPanel.overview.published')}</dt>
                <dd>{formatRelativeTime(Date.parse(publishedAt), i18n.language)}</dd>
              </div>
            ) : null}
          </dl>

          <div className="studio-actions">
            {catalogLive && game.slug ? (
              <button type="button" className="primary-btn" onClick={onPlay}>
                <PixelIcon name="play" size={12} /> {t('studioShell.playPublic')}
              </button>
            ) : null}
            <button type="button" className="secondary-btn" onClick={onOpenPlaytest}>
              <PixelIcon name="play" size={12} /> {t('studioPanel.overview.playtest')}
            </button>
            {showBuild ? (
              <button type="button" className="secondary-btn" onClick={onOpenVersions}>
                <PixelIcon name="wrench" size={12} /> {t('studioManage.tabVersions')}
              </button>
            ) : null}
          </div>

          {game.slug && showBuild && isOwner ? (
            <div className="studio-manage-share-block">
              <DraftShareControl game={game} live={catalogLive} onSharedChange={onDraftSharedChange} />
            </div>
          ) : null}
        </section>

        {catalogLive && game.slug ? (
          <StudioManageStatsCard
            game={game}
            health={health}
            days={days}
            healthDays={healthDays}
            truncated={truncated}
            scorecard={scorecard}
            onDaysChange={onDaysChange}
          />
        ) : null}

        {isOwner && catalogLive && game.slug ? (
          <section
            className="studio-manage-card"
            data-testid="studio-manage-improvements-card"
            aria-label={t('studioManage.improvementsTitle')}
          >
            <h4 className="studio-manage-card-title">{t('studioManage.improvementsTitle')}</h4>
            <SuggestedImprovements slug={game.slug} />
            <div className="studio-manage-subblock">
              <AutonomySetting slug={game.slug} />
            </div>
          </section>
        ) : null}

        {isOwner && game.slug && showBuild ? (
          <section
            className="studio-manage-card"
            data-testid="studio-manage-community-card"
            aria-label={t('studioManage.communityTitle')}
          >
            <h4 className="studio-manage-card-title">{t('studioManage.communityTitle')}</h4>
            <DreamsSetting slug={game.slug} />
            {catalogLive ? (
              <div className="studio-manage-subblock">
                <ContributionsSetting slug={game.slug} />
                <ProposalReviewPanel scope="mine" slug={game.slug} />
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      {isOwner && showBuild && (!publishedJob || catalogLive) ? (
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
