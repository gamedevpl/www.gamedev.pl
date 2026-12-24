import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../AuthContext.js';
import { submitContact, type ContactError } from '../../contactApi.js';

const sentKey = (slug: string) => `gdpl.landingRequest.${slug}`;

function readSent(slug: string): boolean {
  try {
    return localStorage.getItem(sentKey(slug)) !== null;
  } catch {
    return false;
  }
}

// Asks for a custom game page without leaving Studio.
export function StudioLandingRequest({ slug, title }: { slug: string; title: string }): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [typedEmail, setTypedEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>(() => (readSent(slug) ? 'sent' : 'idle'));
  const [error, setError] = useState<string | null>(null);

  const accountEmail = user?.email?.trim() ?? '';
  const email = accountEmail || typedEmail.trim();

  const send = async () => {
    setState('sending');
    setError(null);
    try {
      await submitContact({
        name: (user?.name?.trim() || slug).slice(0, 100),
        email,
        message: `Custom game page request\nGame: ${title}\nSlug: ${slug}`,
      });
      try {
        localStorage.setItem(sentKey(slug), new Date().toISOString());
      } catch {
        // Private mode: the note lasts until reload.
      }
      setState('sent');
    } catch (err) {
      setError(t((err as ContactError).status === 429 ? 'contact.rateLimited' : 'studioPanel.landing.requestError'));
      setState('idle');
    }
  };

  return (
    <section className="studio-landing-request" data-testid="studio-landing-request">
      <div className="studio-landing-request-copy">
        <h3 className="studio-manage-card-title">{t('studioPanel.landing.offerTitle')}</h3>
        <p>{t('studioPanel.landing.offer')}</p>
      </div>
      {state === 'sent' ? (
        <p className="studio-landing-request-sent" role="status">
          {t('studioPanel.landing.requestSent')}
        </p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {accountEmail ? null : (
            <input
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              aria-label={t('contact.email')}
              placeholder={t('contact.email')}
              value={typedEmail}
              onChange={(event) => setTypedEmail(event.target.value)}
            />
          )}
          <button type="submit" className="studio-cta" disabled={state === 'sending'}>
            {state === 'sending' ? t('contact.sending') : t('studioPanel.landing.request')}
          </button>
          <p>
            {accountEmail
              ? t('studioPanel.landing.requestReplyTo', { email: accountEmail })
              : t('studioPanel.landing.requestReply')}
          </p>
          {error ? (
            <p className="studio-error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
