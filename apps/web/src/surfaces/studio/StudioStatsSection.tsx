import { useEffect, useState } from 'react';
import { StudioPerformance } from './StudioPerformance.js';
import { useTranslation } from 'react-i18next';
import type { GameHealth } from '../../healthApi.js';
import type { StudioGame, StudioScorecard } from '../../studioApi.js';
import { formatSeconds } from '../../relativeTime.js';
import { fetchLandingStatus } from '../../landingMessage.js';
import { StudioDaysSwitch } from './StudioDaysSwitch.js';
import { StudioLandingStats } from './StudioLandingStats.js';
import { GAMES_PATH_SEGMENT, gamePath } from '../../core/router.js';

function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export type StudioStatsView = 'traffic' | 'page' | 'performance' | 'feedback';

type LandingSource = { path: string; canManage: boolean };

// Only a game with its own published page has page numbers.
function useLandingReport(slug: string | undefined): LandingSource | null {
  const [source, setSource] = useState<LandingSource | null>(null);
  useEffect(() => {
    let cancelled = false;
    setSource(null);
    if (!slug) return undefined;
    fetchLandingStatus(slug)
      .then((status) => {
        if (cancelled || !status.allowed || !status.published) return;
        setSource({
          path: status.pagePath ?? gamePath(GAMES_PATH_SEGMENT, slug),
          canManage: status.canManageStores === true,
        });
      })
      // Without it the other views still work.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return source;
}

export function StatsSection({
  game,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  onDaysChange,
  view,
  onViewChange,
}: {
  game: StudioGame;
  health: GameHealth | null;
  days: number;
  // Null when the health read failed.
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  onDaysChange: (days: number) => void;
  view: StudioStatsView;
  onViewChange: (view: StudioStatsView) => void;
}) {
  const { t } = useTranslation();
  const isOwner = game.viewerRole !== 'editor';
  const hasPerformance = Boolean((game.publishedAt || game.livePublishedAt) && game.live !== false && isOwner);
  const landing = useLandingReport(game.slug);
  const [reloads, setReloads] = useState(0);
  const views: StudioStatsView[] = [
    'traffic',
    ...(landing ? ['page' as const] : []),
    ...(hasPerformance ? ['performance' as const] : []),
    'feedback',
  ];
  const activeView = views.includes(view) ? view : 'traffic';
  const hasEndings = Boolean(health?.outcomes && health.outcomes.won + health.outcomes.lost + health.outcomes.quit > 0);

  if (!game.slug) {
    return <p className="studio-empty">{t('studioPanel.stats.noSlug')}</p>;
  }

  return (
    <div className="studio-stats-page" data-testid="studio-stats-page">
      <div className="studio-stats">
        <div className="studio-stats-toolbar">
          <nav className="studio-stats-views" aria-label={t('studioPanel.stats.views')}>
            {views.map((entry) => (
              <button key={entry} type="button" aria-pressed={activeView === entry} onClick={() => onViewChange(entry)}>
                {t(`studioPanel.stats.view.${entry}`)}
                {entry === 'feedback' && scorecard && (
                  <span className="studio-stats-badge">
                    {scorecard.feedbackCount + scorecard.votes.up + scorecard.votes.down}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <StudioDaysSwitch
            value={days}
            onChange={onDaysChange}
            ariaLabel={t('studioManage.windowGroup')}
            className="health-windows"
            hidden={activeView === 'feedback'}
            trailingSlot={
              activeView === 'page' ? (
                <button
                  type="button"
                  className="studio-days-reload"
                  aria-label={t('landingStats.reload')}
                  title={t('landingStats.reload')}
                  onClick={() => setReloads((count) => count + 1)}
                >
                  ↻
                </button>
              ) : null
            }
          />
        </div>

        <section hidden={activeView !== 'traffic'} aria-label={t('studioPanel.stats.view.traffic')}>
          <p className="health-note">{t('studioPanel.stats.trafficScope')}</p>
          {healthDays === null ? <p className="health-note">{t('studioPanel.stats.unavailable')}</p> : null}
          {healthDays && healthDays.length > 0 ? (
            <p className="studio-stats-range">
              {t('studioPanel.stats.range', { from: healthDays[healthDays.length - 1], to: healthDays[0] })}
            </p>
          ) : null}
          {truncated ? <p className="health-note">{t('studioPanel.stats.truncated')}</p> : null}

          {healthDays === null ? null : !health || health.sessions === 0 ? (
            <p className="studio-empty">{t('studioPanel.stats.empty')}</p>
          ) : (
            <ul className="funnel-stats">
              <li>
                <span className="funnel-stat-value">{health.sessions}</span>
                <span className="funnel-stat-label">{t('studioPanel.stats.sessions')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">
                  {health.bounces} ({percent(health.sessions === 0 ? 0 : health.bounces / health.sessions)})
                </span>
                <span className="funnel-stat-label">{t('studioPanel.stats.bounces')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">{formatSeconds(health.medianPlaySeconds)}</span>
                <span className="funnel-stat-label">{t('studioPanel.stats.medianPlay')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">{formatSeconds(health.totalPlaySeconds)}</span>
                <span className="funnel-stat-label">{t('studioPanel.stats.totalPlay')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">{health.errors}</span>
                <span className="funnel-stat-label">{t('studioPanel.stats.errors')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">{percent(health.stallRate)}</span>
                <span className="funnel-stat-label">{t('studioPanel.stats.stallRate')}</span>
              </li>
              <li>
                <span className="funnel-stat-value">
                  {health.medianFps === null ? '—' : Math.round(health.medianFps)}
                </span>
                <span className="funnel-stat-label">{t('studioPanel.stats.medianFps')}</span>
              </li>
              <li data-testid="studio-stats-finish-rate">
                <span className="funnel-stat-value">{hasEndings ? percent(health.finishRate) : '—'}</span>
                <span className="funnel-stat-label">{t('studioManage.finishRateLabel')}</span>
                {!hasEndings ? <span className="health-note">{t('studioManage.finishRateNoEvents')}</span> : null}
              </li>
            </ul>
          )}

          {health?.errorSamples && health.errorSamples.length > 0 ? (
            <div className="studio-error-samples">
              <h3 className="health-section-title">{t('studioPanel.stats.errorSamples')}</h3>
              <ul>
                {health.errorSamples.map((sample) => (
                  <li key={sample.message}>
                    <code>{sample.message}</code>
                    <span className="health-error-count">×{sample.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
        {hasPerformance && (
          <div hidden={activeView !== 'performance'}>
            <StudioPerformance key={game.slug} slug={game.slug} days={days} />
          </div>
        )}
        <section hidden={activeView !== 'feedback'} aria-label={t('studioPanel.stats.reactions')}>
          {scorecard ? (
            <PlayerReactions scorecard={scorecard} />
          ) : (
            <p className="health-note">{t('studioPanel.stats.reactionsUnavailable')}</p>
          )}
        </section>
        {landing && activeView === 'page' ? (
          <section aria-label={t('landingStats.title')}>
            <StudioLandingStats key={`${game.slug}-${days}-${reloads}`} slug={game.slug} days={days} {...landing} />
          </section>
        ) : null}
      </div>
    </div>
  );
}

// Votes and player notes come from the nightly scorecard's fixed roll.

// Themes are player-written text, labelled so they read as theirs.
export function PlayerReactions({ scorecard }: { scorecard: StudioScorecard | null }) {
  const { t } = useTranslation();

  // Absent, not zero: this game has not been rolled up yet.
  if (!scorecard) return null;

  const themes = scorecard.untrustedThemes ?? [];
  const up = scorecard.votes?.up ?? 0;
  const down = scorecard.votes?.down ?? 0;
  const notes = scorecard.feedbackCount ?? 0;
  const nothingYet = up === 0 && down === 0 && notes === 0;

  return (
    <div className="studio-reactions">
      <h3 className="health-section-title">{t('studioPanel.stats.reactions')}</h3>
      <p className="studio-stats-range">
        {t('studioPanel.stats.reactionsWindow', { days: scorecard.windowDays ?? 28 })}
      </p>

      {nothingYet ? (
        <p className="studio-empty">{t('studioPanel.stats.reactionsEmpty')}</p>
      ) : (
        <ul className="funnel-stats">
          <li>
            <span className="funnel-stat-value">
              {scorecard.votes.up}↑ {scorecard.votes.down}↓
            </span>
            <span className="funnel-stat-label">{t('studioPanel.stats.votes')}</span>
          </li>
          <li>
            <span className="funnel-stat-value">{scorecard.feedbackCount}</span>
            <span className="funnel-stat-label">{t('studioPanel.stats.notes')}</span>
          </li>
        </ul>
      )}

      {themes.length > 0 ? (
        <div className="studio-themes">
          <h4 className="studio-themes-title">{t('studioPanel.stats.themes')}</h4>
          <p className="health-note">{t('studioPanel.stats.themesNote')}</p>
          <ul className="studio-theme-list">
            {themes.map((entry) => (
              <li key={entry.theme}>
                {entry.theme} <span className="health-error-count">×{entry.count}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
