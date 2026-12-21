import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LANDING_TAG, type LandingTags } from '@gamedevpl/contract';

const fields = ['source', 'medium', 'campaign'] as const;
const samples = ['x', 'social', 'demo'];
const valuesFor = (row: LandingTags) => ({
  source: row.utmSource ?? '',
  medium: row.utmMedium ?? '',
  campaign: row.utmCampaign ?? '',
});
function campaignUrl(path: string, row: LandingTags) {
  const url = new URL(path, window.location.origin);
  const values = valuesFor(row);
  for (const key of fields) if (values[key]) url.searchParams.set('utm_' + key, values[key]);
  return url.href;
}

export function CampaignLinks({ slug, path, initial }: { slug: string; path: string; initial: LandingTags[] }) {
  const { t } = useTranslation();
  const [values, setValues] = useState(valuesFor({}));
  const [list, setList] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'manual' | 'copied' | 'limit' | 'saveError' | 'removed'>();
  const normalized = fields.map((k) => values[k].trim().toLowerCase());
  const invalid = normalized.some((item) => item && !LANDING_TAG.test(item));
  const [source, medium, campaign] = normalized;
  const tags = {
    utmSource: source ?? '',
    ...(medium ? { utmMedium: medium } : {}),
    ...(campaign ? { utmCampaign: campaign } : {}),
  };
  const current = campaignUrl(path, tags);
  const selected = list.findIndex((row) => campaignUrl(path, row) === current);
  async function change(action: 'add' | 'remove') {
    setBusy(true);
    setResult(undefined);
    try {
      const res = await fetch(
        (import.meta.env.VITE_API_BASE_URL ?? '') + '/api/games/' + encodeURIComponent(slug) + '/landing/campaigns',
        {
          method: 'PUT',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, tags }),
        },
      );
      if (!res.ok) {
        setResult(res.status === 409 ? 'limit' : 'saveError');
        return;
      }
      const data = (await res.json()) as { registered: LandingTags[] };
      if (!Array.isArray(data.registered)) throw Error('campaigns');
      setList(data.registered);
      if (action === 'remove') {
        setValues(valuesFor({}));
        setResult('removed');
      }
    } catch {
      setResult('saveError');
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(current);
      setResult('copied');
    } catch {
      setResult('manual');
    }
  }
  return (
    <details className="landing-campaign">
      <summary>{t('landingStats.builder')}</summary>
      <p>{t('landingStats.safe')}</p>
      {list.length > 0 && (
        <label>
          {t('landingStats.saved')}
          <select
            disabled={busy}
            value={selected}
            onChange={(event) => {
              setResult(undefined);
              setValues(valuesFor(list[Number(event.target.value)] ?? {}));
            }}
          >
            <option value={-1}>{t('landingStats.new')}</option>
            {list.map((row, i) => (
              <option key={campaignUrl(path, row)} value={i}>
                {[row.utmSource, row.utmMedium || '—', row.utmCampaign || '—'].join(' / ')}
              </option>
            ))}
          </select>
        </label>
      )}
      {fields.map((key, i) => (
        <label key={key}>
          {t('landingStats.' + key)}
          <input
            type="text"
            disabled={busy}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            value={values[key]}
            placeholder={samples[i]}
            onChange={(event) => {
              setResult(undefined);
              setValues({ ...values, [key]: event.target.value });
            }}
          />
        </label>
      ))}
      {invalid ? (
        <p role="alert">{t('landingStats.invalid')}</p>
      ) : selected < 0 ? (
        <button type="button" className="secondary-btn" disabled={busy || !source} onClick={() => void change('add')}>
          {t('landingStats.save')}
        </button>
      ) : (
        <>
          <input readOnly aria-label={t('landingStats.link')} value={current} onFocus={(e) => e.target.select()} />
          <button type="button" disabled={busy} className="secondary-btn" onClick={() => void copy()}>
            {t('landingStats.copy')}
          </button>
          <button type="button" disabled={busy} className="ls-remove" onClick={() => void change('remove')}>
            {t('landingStats.remove')}
          </button>
        </>
      )}
      {result && <span role="status">{t('landingStats.' + result)}</span>}
    </details>
  );
}
