import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RELEASE_STORES, type ReleaseStore } from '@gamedevpl/contract';
import { useAuth } from './AuthContext.js';
import { AppleSignInButton } from './AppleSignInButton.js';
import { GoogleSignInButton } from './GoogleSignInButton.js';
import { pushPermission, requestBrowserPush } from './pushApi.js';
import './releaseAlert.css';

type Proof = { provider: 'google' | 'apple'; idToken: string };
interface Status {
  saved: boolean;
  canEmail: boolean;
  verifyEmail?: boolean;
  closed?: boolean;
  vapidKey: string | null;
}
interface Props {
  slug: string;
  title: string;
  market: ReleaseStore;
  preview: boolean;
  close: (saved?: boolean) => void;
  onSavedChange?: (saved: boolean) => void;
}

export default function ReleaseAlertDialog({ slug, title, market, preview, close, onSavedChange }: Props) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const [proof, setProof] = useState<Proof>();
  const [status, setStatus] = useState<Status>();
  const [email, setEmail] = useState(false);
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<'saved' | 'removed' | 'emailOnly'>();
  const locale = i18n.language.startsWith('pl') ? 'pl' : 'en';
  const guest = !user && !proof;
  const permission = pushPermission();
  const showPush = !!status?.vapidKey && permission !== 'unsupported' && permission !== 'denied';
  const authError = useCallback(() => setError(t('release.authError')), [t]);
  const request = useCallback(
    async (
      action: 'status' | 'subscribe' | 'cancel',
      signal?: AbortSignal,
      options?: { email: boolean; push?: PushSubscriptionJSON },
    ) => {
      const response = await fetch((import.meta.env.VITE_API_BASE_URL ?? '') + '/api/auth/release-alert', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, store: market, locale, proof, action, ...options }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error('release alert ' + response.status);
      return response.json() as Promise<Status>;
    },
    [slug, market, locale, proof],
  );

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (preview || guest) return;
    const ctrl = new AbortController();
    setError('');
    request('status', ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return;
        setStatus(data);
        setEmail(data.canEmail);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(t('release.error'));
      });
    return () => ctrl.abort();
  }, [request, guest, preview, t]);

  const submit = async () => {
    if (!status || busy) return;
    setBusy(true);
    setError('');
    try {
      if (status.saved) {
        await request('cancel');
        setResult('removed');
        return;
      }
      let subscription: PushSubscriptionJSON | undefined;
      if (push && status.vapidKey) {
        try {
          subscription = (await requestBrowserPush(status.vapidKey))?.toJSON();
        } catch {
          // The selected email can still be saved.
        }
        if (!subscription && !email) {
          setPush(false);
          setError(t('release.pushError'));
          return;
        }
      }
      if (!dialog.current?.open) return;
      const response = await request('subscribe', undefined, {
        email,
        ...(subscription ? { push: subscription } : {}),
      });
      if (!response.saved) throw Error('not subscribed');
      setResult(push && !subscription ? 'emailOnly' : 'saved');
    } catch {
      setError(t('release.error'));
    } finally {
      setBusy(false);
    }
  };
  const saved = result ? result !== 'removed' : status?.saved;
  useEffect(() => {
    if (saved !== undefined) onSavedChange?.(saved);
  }, [saved, onSavedChange]);
  const finish = () => close(saved);
  const canSubmit = !!status && (status.saved || email || (showPush && push));
  return (
    <dialog
      ref={dialog}
      className="release-alert"
      aria-labelledby="release-title"
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        finish();
      }}
    >
      <div className="release-brand">
        gamedev<span>.pl</span>
      </div>
      <h2 id="release-title">
        {title} · {RELEASE_STORES[market]}
      </h2>
      {preview ? (
        <p>{t('release.preview')}</p>
      ) : result ? (
        <p role="status">{t('release.' + result)}</p>
      ) : guest ? (
        <>
          <p>{t('release.signIn')}</p>
          <div className="release-auth">
            <GoogleSignInButton
              onCredential={(idToken) => setProof({ provider: 'google', idToken })}
              onError={authError}
            />
            <AppleSignInButton
              onCredential={(idToken) => setProof({ provider: 'apple', idToken })}
              onError={authError}
            />
          </div>
        </>
      ) : status?.saved ? (
        <p>{t('release.active')}</p>
      ) : status?.closed ? (
        <p>{t('release.noPending')}</p>
      ) : status ? (
        <>
          <p>{t('release.choose')}</p>
          {status.verifyEmail ? <p className="release-note">{t('release.verify')}</p> : null}
          <fieldset disabled={busy}>
            {status.canEmail ? (
              <label>
                <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
                {t('release.email')}
              </label>
            ) : null}
            {showPush ? (
              <label>
                <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
                {t('release.desktop')}
              </label>
            ) : null}
          </fieldset>
          {!status.canEmail && !showPush ? (
            <p>{t('release.unavailable')}</p>
          ) : (
            <p className="release-note">{t('release.manage')}</p>
          )}
        </>
      ) : error ? null : (
        <p role="status">{t('release.loading')}</p>
      )}
      {error ? <p role="alert">{error}</p> : null}
      <div className="release-actions">
        <button type="button" onClick={finish}>
          {t(busy || result || preview || !status ? 'release.close' : 'release.back')}
        </button>
        {status && (!status.closed || status.saved) && !result ? (
          <button className="release-confirm" type="button" disabled={busy || !canSubmit} onClick={() => void submit()}>
            {t(busy ? 'release.saving' : status.saved ? 'release.cancel' : 'release.confirm')}
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
