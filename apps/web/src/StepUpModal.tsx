import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { startAuthentication } from '@simplewebauthn/browser';
import type { StepUpAction, StepUpChallengeResponse, StepUpMethod, StepUpProof } from '@gamedevpl/contract';
import { AppleSignInButton } from './AppleSignInButton.js';
import { useAuth } from './AuthContext.js';
import { GoogleSignInButton } from './GoogleSignInButton.js';
import { PixelIcon } from './PixelIcon.js';
import {
  requestStepUpChallenge,
  sendStepUpEmailCode,
  subscribeStepUp,
  verifyStepUp,
  type StepUpError,
} from './stepUpApi.js';
import { useModalFocusTrap } from './useModalFocusTrap.js';
import './StepUpModal.css';

type Pending = Parameters<Parameters<typeof subscribeStepUp>[0]>[0];

// Asks for a fresh sign-in, then hands back a grant.
export function StepUpHost(): JSX.Element | null {
  const [pending, setPending] = useState<Pending>(null);
  useEffect(() => subscribeStepUp(setPending), []);
  if (!pending) return null;
  return <StepUpModal key={pending.required.action + pending.required.resource} pending={pending} />;
}

function StepUpModal({ pending }: { pending: NonNullable<Pending> }): JSX.Element {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => pending.resolve(null), [pending]);
  useModalFocusTrap(true, cardRef, close);
  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={cardRef}
        className="auth-modal-card step-up-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-up-title"
        data-testid="step-up-modal"
        data-step-up=""
        onClick={(event) => event.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={close} aria-label={t('stepUp.close')}>
          &times;
        </button>
        <StepUpPanel
          action={pending.required.action as StepUpAction}
          resource={pending.required.resource}
          onGrant={pending.resolve}
        />
      </div>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}

// The confirmation itself, shared by the dialog and /step-up.
export function StepUpPanel({
  action,
  resource,
  accountHint,
  onGrant,
}: {
  action: StepUpAction;
  resource: string;
  accountHint?: string;
  onGrant: (grant: string) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const [otherAccount, setOtherAccount] = useState(false);
  const [challenge, setChallenge] = useState<StepUpChallengeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const fresh = useCallback(async () => {
    setChallenge(null);
    setSentTo(null);
    setCode('');
    try {
      setChallenge(await requestStepUpChallenge(action, resource, accountHint));
    } catch (caught) {
      if ((caught as StepUpError).code === 'account_mismatch') setOtherAccount(true);
      else setError(t('stepUp.errors.start'));
    }
  }, [accountHint, action, resource, t]);

  useEffect(() => {
    void fresh();
  }, [fresh]);

  // An expired challenge is replaced once, so a late send still works.
  const sendCode = async (challengeId: string) => {
    setBusy(true);
    setError(null);
    try {
      const sent = await sendStepUpEmailCode(challengeId).catch(async (caught: StepUpError) => {
        if (caught.code !== 'challenge_invalid') throw caught;
        const next = await requestStepUpChallenge(action, resource, accountHint);
        setChallenge(next);
        return sendStepUpEmailCode(next.challengeId);
      });
      setSentTo(sent.sentTo);
    } catch (caught) {
      const tooMany = (caught as StepUpError).code === 'too_many_codes';
      setError(t(tooMany ? 'stepUp.errors.tooManyCodes' : 'stepUp.errors.send'));
    } finally {
      setBusy(false);
    }
  };

  const prove = useCallback(
    async (method: StepUpMethod, proof: () => Promise<StepUpProof>) => {
      if (!challenge || busy) return;
      setBusy(true);
      setError(null);
      try {
        const verified = await verifyStepUp(challenge.challengeId, method, await proof());
        onGrant(verified.grant);
      } catch (caught) {
        const reason = (caught as StepUpError).reason;
        const copy: Record<string, string> = {
          wrong_account: 'stepUp.errors.wrongAccount',
          wrong_code: 'stepUp.errors.wrongCode',
          code_expired: 'stepUp.errors.codeExpired',
          too_many_attempts: 'stepUp.errors.tooManyAttempts',
        };
        setError(t(copy[reason ?? ''] ?? 'stepUp.errors.failed'));
        // A wrong code may be retried; anything else needs a new challenge.
        if (method === 'email_otp' && reason === 'wrong_code') setCode('');
        else await fresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, challenge, fresh, onGrant, t],
  );

  if (otherAccount) {
    return (
      <div className="step-up auth-modal-body" data-testid="step-up-other-account">
        <p role="alert">{t('stepUp.errors.otherAccount')}</p>
        <button type="button" className="primary-btn" onClick={() => void logout()}>
          {t('stepUp.signOut')}
        </button>
      </div>
    );
  }

  const methods = challenge?.methods ?? [];
  const passkey = async (): Promise<StepUpProof> => {
    const optionsJSON = challenge?.webauthn as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'];
    return { credential: { ...(await startAuthentication({ optionsJSON })) } };
  };
  return (
    <div className="step-up">
      <div className="auth-modal-header">
        <span className="step-up-badge" aria-hidden="true">
          <PixelIcon name="lock" size={24} />
        </span>
        <h2 id="step-up-title">{t('stepUp.title')}</h2>
        <p>{t('stepUp.subtitle')}</p>
      </div>
      {error && (
        <div className="auth-error-banner" role="alert">
          {error}
        </div>
      )}
      <div className="auth-modal-body">
        {!challenge && !error ? <p>{t('stepUp.loading')}</p> : null}
        {challenge?.webauthn && methods.includes('passkey') ? (
          <button
            type="button"
            className="primary-btn"
            disabled={busy}
            onClick={() => void prove('passkey', passkey)}
            data-testid="step-up-passkey"
          >
            {t('stepUp.passkey')}
          </button>
        ) : null}
        {challenge && methods.includes('google') ? (
          <GoogleSignInButton
            key={`g-${challenge.challengeId}`}
            nonce={challenge.providerNonce}
            onCredential={(idToken) => void prove('google', async () => ({ idToken }))}
            onError={() => setError(t('stepUp.errors.failed'))}
          />
        ) : null}
        {challenge && methods.includes('apple') ? (
          <AppleSignInButton
            key={`a-${challenge.challengeId}`}
            nonce={challenge.providerNonce}
            onCredential={(idToken) => void prove('apple', async () => ({ idToken }))}
            onError={() => setError(t('stepUp.errors.failed'))}
          />
        ) : null}
        {challenge && methods.includes('email_otp') ? (
          sentTo ? (
            <form
              className="step-up-code"
              onSubmit={(event) => {
                event.preventDefault();
                void prove('email_otp', async () => ({ code }));
              }}
            >
              <label htmlFor="step-up-code">{t('stepUp.codeSent', { email: sentTo })}</label>
              <input
                id="step-up-code"
                data-testid="step-up-code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              <button type="submit" className="primary-btn" disabled={busy || code.length !== 6}>
                {t('stepUp.confirmCode')}
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="secondary-btn"
              disabled={busy}
              data-testid="step-up-email"
              onClick={() => void sendCode(challenge.challengeId)}
            >
              {t('stepUp.sendCode', { email: challenge.email ?? '' })}
            </button>
          )
        ) : null}
        {challenge && methods.includes('dev') ? (
          <button
            type="button"
            className="primary-btn"
            disabled={busy}
            onClick={() => void prove('dev', async () => ({}))}
            data-testid="step-up-dev"
          >
            {t('stepUp.devConfirm')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
