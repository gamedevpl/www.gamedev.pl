import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { StepUpChallengeResponse, StepUpMethod, StepUpProof } from '@gamedevpl/contract';
import { AppleSignInButton } from './AppleSignInButton.js';
import { GoogleSignInButton } from './GoogleSignInButton.js';
import { PixelIcon } from './PixelIcon.js';
import { requestStepUpChallenge, subscribeStepUp, verifyStepUp, type StepUpError } from './stepUpApi.js';
import { useModalFocusTrap } from './useModalFocusTrap.js';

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
  const [challenge, setChallenge] = useState<StepUpChallengeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { action, resource } = pending.required;
  const close = useCallback(() => pending.resolve(null), [pending]);
  useModalFocusTrap(true, cardRef, close);

  const fresh = useCallback(async () => {
    setChallenge(null);
    try {
      setChallenge(await requestStepUpChallenge(action, resource));
    } catch {
      setError(t('stepUp.errors.start'));
    }
  }, [action, resource, t]);

  useEffect(() => {
    void fresh();
  }, [fresh]);

  const prove = useCallback(
    async (method: StepUpMethod, proof: StepUpProof) => {
      if (!challenge || busy) return;
      setBusy(true);
      setError(null);
      try {
        const verified = await verifyStepUp(challenge.challengeId, method, proof);
        pending.resolve(verified.grant);
      } catch (caught) {
        const reason = (caught as StepUpError).reason;
        setError(t(reason === 'wrong_account' ? 'stepUp.errors.wrongAccount' : 'stepUp.errors.failed'));
        // A challenge is single-use, so every retry needs a new one.
        await fresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, challenge, fresh, pending, t],
  );

  const methods = challenge?.methods ?? [];
  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={cardRef}
        className="auth-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-up-title"
        data-testid="step-up-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={close} aria-label={t('stepUp.close')}>
          &times;
        </button>
        <div className="auth-modal-header">
          <h2 id="step-up-title">
            <PixelIcon name="lock" size={18} /> {t('stepUp.title')}
          </h2>
          <p>{t('stepUp.subtitle')}</p>
        </div>
        {error && (
          <div className="auth-error-banner" role="alert">
            {error}
          </div>
        )}
        <div className="auth-modal-body">
          {!challenge && !error ? <p>{t('stepUp.loading')}</p> : null}
          {challenge && methods.includes('google') ? (
            <GoogleSignInButton
              key={`g-${challenge.challengeId}`}
              nonce={challenge.providerNonce}
              onCredential={(idToken) => void prove('google', { idToken })}
              onError={() => setError(t('stepUp.errors.failed'))}
            />
          ) : null}
          {challenge && methods.includes('apple') ? (
            <AppleSignInButton
              key={`a-${challenge.challengeId}`}
              nonce={challenge.providerNonce}
              onCredential={(idToken) => void prove('apple', { idToken })}
              onError={() => setError(t('stepUp.errors.failed'))}
            />
          ) : null}
          {challenge && methods.includes('dev') ? (
            <button
              type="button"
              className="primary-btn"
              disabled={busy}
              onClick={() => void prove('dev', {})}
              data-testid="step-up-dev"
            >
              {t('stepUp.devConfirm')}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}
