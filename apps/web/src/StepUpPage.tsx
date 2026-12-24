import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { AuthModal } from './AuthModal.js';
import { StepUpPanel } from './StepUpModal.js';
import { parseStepUpPage, stepUpReturnUrl } from './stepUpPageRequest.js';

// The Studio app opens this in an in-app browser.
export default function StepUpPage(): JSX.Element {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const request = parseStepUpPage(window.location.search, window.location.origin);
  return (
    <main className="auth-modal-card" style={{ margin: '2rem auto' }} data-testid="step-up-page">
      {!request ? (
        <p role="alert">{t('stepUp.errors.badLink')}</p>
      ) : loading ? (
        <p>{t('stepUp.loading')}</p>
      ) : !user ? (
        <AuthModal isOpen onClose={() => undefined} />
      ) : (
        <StepUpPanel
          action={request.action}
          resource={request.resource}
          accountHint={request.account}
          onGrant={(grant) => window.location.replace(stepUpReturnUrl(request, grant))}
        />
      )}
    </main>
  );
}
