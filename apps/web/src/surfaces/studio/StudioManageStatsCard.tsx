import { useTranslation } from 'react-i18next';
import type { GameHealth } from '../../healthApi.js';
import { formatSeconds } from '../../relativeTime.js';
import { StudioDaysSwitch } from './StudioDaysSwitch.js';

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
  onDaysChange,
  onOpenFullStats,
}: {
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  onDaysChange: (days: number) => void;
  onOpenFullStats: () => void;
}) {
  const { t } = useTranslation();
  const finishPct = formatFinishRate(health);

  return (
    <section className="studio-manage-card studio-manage-stats-card" aria-label={t('studioManage.statsTitle')}>
      <div className="studio-manage-card-head">
        <h3 className="studio-manage-card-title">{t('studioManage.statsTitle')}</h3>
        <div className="studio-manage-card-tools">
          <StudioDaysSwitch value={days} onChange={onDaysChange} ariaLabel={t('studioManage.windowGroup')} />
          <button
            type="button"
            className="secondary-btn"
            data-testid="studio-manage-open-stats-btn"
            onClick={onOpenFullStats}
          >
            {t('studioManage.openFullStats')}
          </button>
        </div>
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
    </section>
  );
}
