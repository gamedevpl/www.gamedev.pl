import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext.js';
import { resolveAccountProviders } from './accountProviders.js';
import { PixelIcon } from './PixelIcon.js';
import './AccountIdentityCard.css';

function isPrivateRelayEmail(email?: string): boolean {
  return Boolean(email && email.toLowerCase().endsWith('@privaterelay.appleid.com'));
}

export function AccountIdentityCard({ onOpenProfile }: { onOpenProfile: () => void }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  if (!user) return null;

  const providers = resolveAccountProviders(user);
  const displayName = user.profileName?.trim() || user.name?.trim() || user.email || user.uid;
  const initial = displayName.trim().charAt(0).toUpperCase() || '?';
  const relay = isPrivateRelayEmail(user.email);
  const memberSince =
    user.createdAt && Number.isFinite(Date.parse(user.createdAt))
      ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(Date.parse(user.createdAt))
      : null;

  return (
    <section
      className="account-identity-card"
      aria-label={t('accountIdentity.heading')}
      data-testid="account-identity-card"
    >
      <div className="account-identity-head">
        <div className="account-identity-avatar" aria-hidden="true">
          {user.picture ? <img src={user.picture} alt="" /> : <span>{initial}</span>}
        </div>
        <div className="account-identity-main">
          <div className="account-identity-name-row">
            <h3 className="account-identity-name">{displayName}</h3>
            {user.admin ? (
              <span className="account-identity-role is-admin">{t('accountIdentity.operator')}</span>
            ) : null}
            {user.tier === 'trusted' ? (
              <span className="account-identity-role is-trusted">{t('accountIdentity.tierTrusted')}</span>
            ) : null}
          </div>
          <div className="account-identity-providers" data-testid="account-identity-providers">
            {providers.length > 0 ? (
              providers.map((provider) => (
                <span key={provider} className={`account-provider-badge is-${provider}`} data-provider={provider}>
                  <span className="account-provider-mark" aria-hidden="true">
                    {provider === 'google' ? (
                      'G'
                    ) : provider === 'apple' ? (
                      <svg width="11" height="11" viewBox="0 0 14 14" fill="currentColor">
                        <path d="M9.6 7.4c0-1.4 1.1-2.1 1.2-2.2-.7-1-1.7-1.1-2.1-1.1-.9-.1-1.7.5-2.2.5-.4 0-1.1-.5-1.9-.5-1 0-1.9.6-2.4 1.4-1 1.8-.3 4.4.7 5.8.5.7 1.1 1.5 1.8 1.4.7 0 1-.5 1.9-.5s1.1.5 1.9.5c.8 0 1.3-.7 1.8-1.4.6-.8.8-1.6.8-1.7 0 0-1.5-.6-1.5-2.2zM8.2 3c.4-.5.7-1.2.6-1.9-.6 0-1.3.4-1.7.9-.4.4-.7 1.1-.6 1.8.6 0 1.3-.3 1.7-.8z" />
                      </svg>
                    ) : (
                      'DEV'
                    )}
                  </span>
                  {t(`accountIdentity.provider.${provider}`)}
                </span>
              ))
            ) : (
              <span className="account-provider-badge">{t('accountIdentity.provider.unknown')}</span>
            )}
          </div>
        </div>
      </div>

      <dl className="account-identity-rows">
        <div className="account-identity-row" data-testid="account-identity-email">
          <dt>{t('accountIdentity.emailLabel')}</dt>
          <dd>
            {user.email ? (
              <>
                <span className="account-identity-email-val">{user.email}</span>
                {relay ? (
                  <span className="account-identity-tag">{t('accountIdentity.appleRelay')}</span>
                ) : user.emailVerified ? (
                  <span className="account-identity-tag is-ok">
                    <PixelIcon name="check" size={11} /> {t('accountIdentity.verified')}
                  </span>
                ) : null}
              </>
            ) : (
              <span className="account-identity-muted">{t('accountIdentity.noEmail')}</span>
            )}
          </dd>
        </div>

        <div className="account-identity-row" data-testid="account-identity-handle">
          <dt>{t('accountIdentity.handleLabel')}</dt>
          <dd>
            {user.handle ? (
              <span className="account-identity-handle-val">
                @{user.handle} <span className="account-identity-muted">· gamedev.pl/{user.handle}</span>
              </span>
            ) : (
              <span className="account-identity-handle-empty">
                <span className="account-identity-muted">{t('accountIdentity.noHandle')}</span>
                <button type="button" className="link-btn" onClick={onOpenProfile}>
                  {t('avatarMenu.claimHandle')}
                </button>
              </span>
            )}
          </dd>
        </div>

        {memberSince ? (
          <div className="account-identity-row">
            <dt>{t('accountIdentity.memberSinceLabel')}</dt>
            <dd>{memberSince}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
