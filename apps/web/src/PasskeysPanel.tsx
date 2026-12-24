import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import type { PasskeySummary } from '@gamedevpl/contract';
import { listPasskeys, registerPasskey, removePasskey } from './stepUpApi.js';
import { formatRelativeTime } from './relativeTime.js';

// Passkeys confirm changes with Face ID, Touch ID or a PIN.
export function PasskeysPanel(): JSX.Element {
  const { t, i18n } = useTranslation();
  const [passkeys, setPasskeys] = useState<PasskeySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = browserSupportsWebAuthn();

  const load = useCallback(async () => {
    try {
      setPasskeys(await listPasskeys());
    } catch {
      setError(t('passkeys.errors.load'));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
    } catch (caught) {
      // A cancelled system prompt is not an error worth showing.
      if ((caught as Error).name !== 'NotAllowedError') setError(t(failure));
    } finally {
      setBusy(false);
    }
  };

  const name = navigator.platform?.startsWith('Mac') ? 'Mac' : t('passkeys.defaultName');
  return (
    <section className="recipient-code" aria-label={t('passkeys.title')} data-testid="passkeys-panel">
      <p className="studio-rail-credentials-hint">{t('passkeys.hint')}</p>
      <ul className="passkeys-list">
        {(passkeys ?? []).map((row) => (
          <li key={row.id} className="recipient-code-row" data-testid="passkey-row">
            <span className="recipient-code-label">{row.name}</span>
            <span>{t('passkeys.added', { when: formatRelativeTime(Date.parse(row.createdAt), i18n.language) })}</span>
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => void run(() => removePasskey(row.id), 'passkeys.errors.remove')}
            >
              {t('passkeys.remove')}
            </button>
          </li>
        ))}
      </ul>
      {supported ? (
        <button
          type="button"
          className="link-btn"
          disabled={busy || passkeys === null}
          onClick={() => void run(() => registerPasskey(name), 'passkeys.errors.add')}
          data-testid="passkey-add"
        >
          {t('passkeys.add')}
        </button>
      ) : (
        <p className="studio-rail-credentials-hint">{t('passkeys.unsupported')}</p>
      )}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
