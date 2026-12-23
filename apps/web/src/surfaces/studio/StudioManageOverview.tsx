import { useTranslation } from 'react-i18next';
import { formatBuildTag } from '../../buildBarModel.js';
import type { GameHealth } from '../../healthApi.js';
import { PixelIcon } from '../../PixelIcon.js';
import { formatRelativeTime } from '../../relativeTime.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { ProposalReviewPanel } from '../review/ProposalReviewPanel.js';
import { StudioManageStatsCard } from './StudioManageStatsCard.js';
import { PlayerReactions } from './StudioStatsSection.js';
import { SuggestedImprovements } from './StudioSuggestions.js';

export function StudioManageOverview({
  game,
  isOwner,
  catalogLive,
  showBuild,
  health,
  days,
  healthDays,
  scorecard,
  onDaysChange,
  onOpenPlaytest,
  onOpenVersions,
  onOpenStats,
}: {
  game: StudioShelfGame;
  isOwner: boolean;
  catalogLive: boolean;
  showBuild: boolean;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
  onOpenPlaytest: () => void;
  onOpenVersions: () => void;
  onOpenStats: () => void;
}) {
  const { t, i18n } = useTranslation();
  const publishedAt = game.publishedAt ?? game.livePublishedAt;
  const pubTag = formatBuildTag(game.publishedVersion);
  const showDecisions = Boolean(isOwner && catalogLive && game.slug);

  return (
    <div className="studio-manage-overview">
      {!isOwner ? (
        <p className="studio-manage-role-note" data-testid="studio-manage-editor-notice">
          <strong>{t('studioShell.roleEditor')}</strong> · {t('studioShell.ownerPublishes')}
        </p>
      ) : null}

      {showDecisions && game.slug ? (
        <div className="studio-manage-card studio-manage-decisions" data-testid="studio-manage-decisions">
          <h4 className="studio-manage-card-title">{t('studioManage.decisionsTitle')}</h4>
          <SuggestedImprovements slug={game.slug} />
          {showBuild ? <ProposalReviewPanel scope="mine" slug={game.slug} /> : null}
        </div>
      ) : null}

      {catalogLive && game.slug ? (
        <StudioManageStatsCard
          health={health}
          days={days}
          healthDays={healthDays}
          onDaysChange={onDaysChange}
          onOpenFullStats={onOpenStats}
        />
      ) : null}

      {catalogLive && scorecard ? (
        <div className="studio-manage-card" data-testid="studio-manage-reactions">
          <PlayerReactions scorecard={scorecard} />
        </div>
      ) : null}

      <section className="studio-manage-card studio-manage-facts" aria-label={t('studioManage.detailsTitle')}>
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
          {pubTag ? (
            <div>
              <dt>{t('studioManage.liveBuildLabel')}</dt>
              <dd>{pubTag}</dd>
            </div>
          ) : null}
          {game.slug ? (
            <div>
              <dt>{t('studioManage.slugLabel')}</dt>
              <dd>
                <code>{game.slug}</code>
              </dd>
            </div>
          ) : null}
        </dl>

        <div className="studio-actions">
          <button type="button" className="secondary-btn" onClick={onOpenPlaytest}>
            <PixelIcon name="play" size={12} /> {t('studioPanel.overview.playtest')}
          </button>
          {showBuild ? (
            <button type="button" className="secondary-btn" onClick={onOpenVersions}>
              <PixelIcon name="wrench" size={12} /> {t('studioManage.tabVersions')}
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
