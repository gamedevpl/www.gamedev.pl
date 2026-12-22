import { useTranslation } from 'react-i18next';
import type { GameHealth } from '../../healthApi.js';
import { formatSeconds } from '../../relativeTime.js';
import type { StudioScorecard } from '../../studioApi.js';
import { StudioDaysSwitch } from './StudioDaysSwitch.js';
import { PlayerReactions } from './StudioStatsSection.js';

function hasRoundEndEvents(health: GameHealth | null | undefined): boolean {
  if (!health?.outcomes) return false;
  return health.outcomes.won + health.outcomes.lost + health.outcomes.quit > 0;
}

function formatFinishRate(health: GameHealth | null | undefined): string | null {
  if (!health || !hasRoundEndEvents(health)) return null;
  return `${Math.round(health.finishRate * 100)}%`;
}

export function StudioManageStatsCard({
  health,
  days,
  healthDays,
  scorecard,
  onDaysChange,
  onOpenFullStats,
}: {
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
  onOpenFullStats: () => void;
}) {
  const { t } = useTranslation();
  const finishPct = formatFinishRate(health);

  return (
    <section className="studio-manage-card studio-manage-stats-card" aria-label={t('studioManage.statsTitle')}>
      <div className="studio-manage-card-head">
        <h4 className="studio-manage-card-title">{t('studioManage.statsTitle')}</h4>
        <StudioDaysSwitch value={days} onChange={onDaysChange} ariaLabel={t('studioManage.windowGroup')} />
      </div>

      {healthDays === null && !health ? (
        <p className="health-note">{t('studioPanel.stats.unavailable')}</p>
      ) : !health || health.sessions === 0 ? (
        <p className="studio-manage-muted">{t('studioPanel.stats.empty')}</p>
      ) : (
        <ul className="studio-manage-kpi-grid">
          <li>
            <span className="studio-manage-kpi-val">{health.sessions}</span>
            <span className="studio-manage-kpi-lbl">{t('studioPanel.stats.sessions')}</span>
          </li>
          <li>
            <span className="studio-manage-kpi-val">{formatSeconds(health.medianPlaySeconds)}</span>
            <span className="studio-manage-kpi-lbl">{t('studioPanel.stats.medianPlay')}</span>
          </li>
          <li data-testid="studio-manage-finish-rate">
            <span className="studio-manage-kpi-val">{finishPct ?? '—'}</span>
            <span className="studio-manage-kpi-lbl">{t('studioManage.finishRateLabel')}</span>
            {finishPct === null ? (
              <span className="studio-manage-kpi-sub">{t('studioManage.finishRateNoEvents')}</span>
            ) : null}
          </li>
          <li>
            <span className="studio-manage-kpi-val">
              {health.medianFps == null ? '—' : Math.round(health.medianFps)}
            </span>
            <span className="studio-manage-kpi-lbl">{t('studioPanel.stats.medianFps')}</span>
          </li>
        </ul>
      )}

      {scorecard ? (
        <div className="studio-manage-reactions-row" data-testid="studio-manage-reactions">
          <div className="studio-manage-reactions-meta">
            <span className="studio-manage-reactions-window">
              {t('studioManage.reactionsWindow', { days: scorecard.windowDays ?? 28 })}
            </span>
          </div>
          <PlayerReactions scorecard={scorecard} />
        </div>
      ) : null}

      <div className="studio-manage-card-foot">
        <button
          type="button"
          className="secondary-btn"
          data-testid="studio-manage-open-stats-btn"
          onClick={onOpenFullStats}
        >
          {t('studioManage.openFullStats')}
        </button>
      </div>
    </section>
  );
}
