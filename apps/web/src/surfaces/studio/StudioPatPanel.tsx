import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './studio-credentials.css';
import './studio-pat.css';
import { stepUpFetch } from '../../stepUpApi.js';

type PatRow = {
  tokenId: string;
  name: string;
  expiresAt: string;
  lastUsedAt?: string;
  expired: boolean;
};

async function patRequest(path: string, init?: RequestInit): Promise<Response> {
  return stepUpFetch(path, { ...init, credentials: 'include' });
}

export function StudioPatPanel() {
  const { t, i18n } = useTranslation();
  const baseId = useId();
  const [tokens, setTokens] = useState<PatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('ci');
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await patRequest('/api/me/access-tokens');
      if (!res.ok) throw new Error('load');
      const body = (await res.json()) as { tokens: PatRow[] };
      setTokens(body.tokens);
    } catch {
      setError(t('patTokens.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function mint() {
    setBusy(true);
    setError(null);
    setSecret(null);
    try {
      const res = await patRequest('/api/me/access-tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, expiresInDays: days }),
      });
      if (!res.ok) throw new Error('mint');
      const body = (await res.json()) as PatRow & { token: string };
      setSecret(body.token);
      await load();
    } catch {
      setError(t('patTokens.mintError'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(tokenId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await patRequest(`/api/me/access-tokens/${tokenId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('revoke');
      setSecret(null);
      await load();
    } catch {
      setError(t('patTokens.revokeError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="studio-credentials-section studio-pat"
      aria-labelledby={`${baseId}-title`}
      data-testid="pat-tokens"
    >
      <h3 id={`${baseId}-title`} className="studio-agent-key-title">
        {t('patTokens.title')}
      </h3>
      <p className="studio-share-hint">{t('patTokens.hint')}</p>
      {loading ? <p className="studio-connect-state">{t('patTokens.loading')}</p> : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {secret ? (
        <div className="studio-credential-confirm" data-testid="pat-secret">
          <p>{t('patTokens.shownOnce')}</p>
          <pre className="studio-connect-snippet studio-pat-secret" tabIndex={0}>
            {secret}
          </pre>
        </div>
      ) : null}
      <div className="studio-connect-actions studio-pat-form">
        <label className="studio-pat-field">
          <span>{t('patTokens.name')}</span>
          <input
            aria-label={t('patTokens.name')}
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="studio-pat-field">
          <span>{t('patTokens.days')}</span>
          <input
            aria-label={t('patTokens.days')}
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(event) => {
              const n = event.target.valueAsNumber;
              setDays(Number.isFinite(n) ? Math.min(365, Math.max(1, Math.trunc(n))) : 1);
            }}
          />
        </label>
        <button
          type="button"
          className="primary-btn studio-credential-action"
          disabled={busy}
          onClick={() => void mint()}
        >
          {busy ? t('patTokens.minting') : t('patTokens.mint')}
        </button>
      </div>
      {!loading && !error && tokens.length === 0 ? (
        <p className="studio-connect-state">{t('patTokens.empty')}</p>
      ) : null}
      <ul className="studio-pat-list">
        {tokens.map((row) => (
          <li key={row.tokenId} className="studio-pat-row">
            <div className="studio-pat-summary">
              <strong>{row.name}</strong>
              <span>
                {t(row.expired ? 'patTokens.expired' : 'patTokens.expires')}{' '}
                <time dateTime={row.expiresAt}>
                  {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(row.expiresAt))}
                </time>
              </span>
            </div>
            <button
              type="button"
              className="studio-credential-action is-danger"
              disabled={busy}
              onClick={() => void revoke(row.tokenId)}
            >
              {t('patTokens.revoke')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
