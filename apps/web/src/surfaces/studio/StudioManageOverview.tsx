import { useTranslation } from 'react-i18next';
import { formatBuildTag } from '../../buildBarModel.js';
import type { GameHealth } from '../../healthApi.js';
import { StudioIcon } from './StudioIcon.js';
import { formatRelativeTime } from '../../relativeTime.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { ProposalReviewPanel } from '../review/ProposalReviewPanel.js';
import { StudioManageStatsCard } from './StudioManageStatsCard.js';
import { StudioCover } from './StudioCover.js';
import { PlayerReactions } from './StudioStatsSection.js';
import { SuggestedImprovements } from './StudioSuggestions.js';

export function StudioManageOverview({
  game,
  cover,
  newerNumber,
  onOpenGamePage,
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
  cover?: string;
  newerNumber: number | null;
  onOpenGamePage?: () => void;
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
      <section className="studio-manage-hero" data-testid="studio-manage-hero">
        <StudioCover title={game.title} src={cover} />
        <div className="studio-manage-hero-copy">
          <h2>{t(catalogLive ? 'studioUi.manage.playersOn' : 'studioUi.manage.notPublic')}</h2>
          {catalogLive && newerNumber ? <p>{t('studioUi.manage.newer')}</p> : null}
          <div className="studio-actions">
            {showBuild ? (
              <button type="button" className="studio-cta is-main" onClick={onOpenPlaytest}>
                <StudioIcon name="play" size={15} />{' '}
                {newerNumber ? t('studioUi.playVersion', { number: newerNumber }) : t('studioUi.play')}
              </button>
            ) : null}
            {catalogLive && onOpenGamePage ? (
              <button type="button" className="studio-cta is-quiet" onClick={onOpenGamePage}>
                {t('studioUi.header.gamePage')}
              </button>
            ) : null}
          </div>
        </div>
      </section>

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
        {showBuild ? (
          <button type="button" className="studio-cta is-muted" onClick={onOpenVersions}>
            {t('studioManage.tabVersions')}
          </button>
        ) : null}
      </section>
    </div>
  );
}
