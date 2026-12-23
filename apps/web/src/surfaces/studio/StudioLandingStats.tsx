import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LANDING_DEPTHS, type LandingReport, type LandingTags } from '@gamedevpl/contract';
import { CampaignLinks } from './CampaignLinks.js';
import { StudioDaysSwitch } from './StudioDaysSwitch.js';
import './studio-landing-stats.css';

function Summary({ data }: { data: LandingReport }) {
  const { t, i18n } = useTranslation();
  const { totals: counts, daily, campaigns } = data;
  const number = new Intl.NumberFormat(i18n.language);
  const date = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  // Days recorded before the split only have a total.
  const unsplit = counts.stores - campaigns.reduce((sum, row) => sum + (row.stores ?? 0), 0);
  const max = Math.max(1, ...daily.map((day) => day.views));
  const [picked, setPicked] = useState<string>();
  const dayLabel = (row: LandingReport['daily'][number]) =>
    date.format(new Date(row.day)) +
    ' · ' +
    t('landingStats.views') +
    ' ' +
    number.format(row.views) +
    ' · ' +
    t('landingStats.visits') +
    ' ' +
    number.format(row.visits);
  function bar(label: string, count: number) {
    const percent = Math.min(100, Math.round((100 * count) / counts.views));
    return (
      <div key={label} className="ls-row">
        <span>{label}</span>
        <b>{number.format(count)}</b>
        <span className="ls-meter">
          <span style={{ width: percent + '%' }} />
        </span>
        <span>{percent}%</span>
      </div>
    );
  }
  if (!counts.views) return <p>{t('landingStats.empty')}</p>;
  return (
    <>
      <div className="ls-counts">
        {(['views', 'visits'] as const).map((key) => (
          <div key={key}>
            {t('landingStats.' + key)}
            <strong>{number.format(counts[key])}</strong>
          </div>
        ))}
      </div>
      {daily.length > 1 && (
        <div>
          <div className="ls-chart" role="group" aria-label={t('landingStats.views')}>
            {daily.map((row) => (
              <button
                type="button"
                key={row.day}
                aria-pressed={picked === row.day}
                aria-label={dayLabel(row)}
                onClick={() => setPicked(picked === row.day ? undefined : row.day)}
                title={dayLabel(row)}
              >
                <span style={{ height: Math.max(3, (100 * row.views) / max) + '%', opacity: row.views ? 1 : 0.18 }} />
              </button>
            ))}
          </div>
          <div className="ls-dates" aria-live="polite">
            {picked ? (
              dayLabel(daily.find((row) => row.day === picked)!)
            ) : (
              <>
                <span>{date.format(new Date(daily[0]!.day))}</span>
                <span>{date.format(new Date(daily.at(-1)!.day))}</span>
              </>
            )}
          </div>
        </div>
      )}
      <p>{t('landingStats.definition')}</p>
      <div className="ls-group">
        <strong>{t('landingStats.actions')}</strong>
        {(['plays', 'stores', 'notify'] as const).map((key) => bar(t('landingStats.' + key), counts[key]))}
      </div>
      <div className="ls-group">
        <strong>{t('landingStats.depth')}</strong>
        {LANDING_DEPTHS.map((step) => bar(step + '%', counts[`scroll${step}`]))}
      </div>
      <p>{t('landingStats.hint')}</p>
      <div className="ls-group">
        <strong>{t('landingStats.campaigns')}</strong>
        <p>
          {t('landingStats.source')} / {t('landingStats.medium')} / {t('landingStats.campaign')}
        </p>
        {campaigns.map((row) => (
          <div
            className="ls-campaign-row"
            key={JSON.stringify([row.utmSource, row.utmMedium, row.utmCampaign, row.other])}
          >
            <strong>
              {row.other
                ? t('landingStats.other')
                : row.utmSource || row.utmMedium || row.utmCampaign
                  ? [row.utmSource || '—', row.utmMedium || '—', row.utmCampaign || '—'].join(' / ')
                  : t('landingStats.untagged')}
            </strong>
            <div>
              {(['views', 'visits', 'plays', 'stores'] as const).map((key) => (
                <span key={key}>
                  {t('landingStats.' + key)} <b>{number.format(row[key] ?? 0)}</b>
                </span>
              ))}
            </div>
          </div>
        ))}
        {unsplit > 0 && <p>{t('landingStats.unsplitStores', { clicks: number.format(unsplit) })}</p>}
      </div>
    </>
  );
}

interface Props {
  slug: string;
  path: string;
  canManage: boolean;
}
type Result = LandingReport & { registered?: LandingTags[] };
function Report({ slug, path, canManage }: Props) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState(7);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<Result | null | 'error'>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const base = import.meta.env.VITE_API_BASE_URL ?? '';
    void fetch(base + '/api/games/' + encodeURIComponent(slug) + '/landing/stats?days=' + period, {
      credentials: 'include',
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('landing_stats');
        const report = (await res.json()) as Result;
        if (!report?.totals || !Array.isArray(report.daily) || !Array.isArray(report.campaigns))
          throw new Error('landing_stats');
        if (!ctrl.signal.aborted) setData(report);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setData('error');
      });
    return () => ctrl.abort();
  }, [slug, period, refresh]);
  return (
    <>
      <StudioDaysSwitch
        value={period}
        onChange={(next) => {
          if (period !== next) {
            setData(null);
            setPeriod(next);
          }
        }}
        ariaLabel={t('studioManage.windowGroup')}
        className="ls-period"
        trailingSlot={
          <button
            type="button"
            className="studio-days-reload"
            aria-label={t('landingStats.reload')}
            title={t('landingStats.reload')}
            onClick={() => {
              setData(null);
              setRefresh((n) => n + 1);
            }}
          >
            ↻
          </button>
        }
      />
      {data === 'error' ? (
        <p role="alert">{t('landingStats.error')}</p>
      ) : data ? (
        <>
          <Summary data={data} />
          {canManage && <CampaignLinks slug={slug} path={path} initial={data.registered ?? []} />}
        </>
      ) : (
        <p role="status">{t('landingStats.loading')}</p>
      )}
    </>
  );
}

export function StudioLandingStats(props: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details className="landing-stats" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('landingStats.title')}</summary>
      {open && (
        <div className="ls-body">
          <Report {...props} />
        </div>
      )}
    </details>
  );
}
