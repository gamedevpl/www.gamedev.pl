import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GameHealth } from '../../healthApi.js';
import { formatSeconds } from '../../relativeTime.js';
import type { StudioGame, StudioScorecard } from '../../studioApi.js';
import { PlayerReactions, StatsSection } from './StudioStatsSection.js';

const WINDOWS = [1, 7, 30];

function hasRoundEndEvents(health: GameHealth | null | undefined): boolean {
  if (!health?.outcomes) return false;
  return health.outcomes.won + health.outcomes.lost + health.outcomes.quit > 0;
}

function formatFinishRate(health: GameHealth | null | undefined): string | null {
  if (!health || !hasRoundEndEvents(health)) return null;
  return `${Math.round(health.finishRate * 100)}%`;
}

export function StudioManageStatsCard({
  game,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  onDaysChange,
}: {
  game: StudioGame;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const finishPct = formatFinishRate(health);

  return (
    <section className="studio-manage-card studio-manage-stats-card" aria-label={t('studioManage.statsTitle')}>
      <div className="studio-manage-card-head">
        <h4 className="studio-manage-card-title">{t('studioManage.statsTitle')}</h4>
        <div className="health-windows" role="group" aria-label={t('studioManage.windowGroup')}>
          {WINDOWS.map((win) => (
            <button
              key={win}
              type="button"
              className={win === days ? 'health-window is-active' : 'health-window'}
              aria-pressed={win === days}
              onClick={() => onDaysChange(win)}
            >
              {win}d
            </button>
          ))}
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

      {scorecard ? (
        <div className="studio-manage-reactions-row" data-testid="studio-manage-reactions">
          <div className="studio-manage-reactions-meta">
            <span className="studio-manage-reactions-window">
              {t('studioManage.reactionsWindow', { days: scorecard.windowDays })}
            </span>
          </div>
          <PlayerReactions scorecard={scorecard} />
        </div>
      ) : null}

      <div className="studio-manage-card-foot">
        <button
          type="button"
          className="secondary-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? t('studioManage.hideFullStats') : t('studioManage.openFullStats')}
        </button>
      </div>

      {expanded ? (
        <div className="studio-manage-full-stats">
          <StatsSection
            game={game}
            health={health}
            days={days}
            healthDays={healthDays}
            truncated={truncated}
            scorecard={scorecard}
            onDaysChange={onDaysChange}
            hideImprovements
          />
        </div>
      ) : null}
    </section>
  );
}
