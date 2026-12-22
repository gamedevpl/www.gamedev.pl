import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { creatorPath } from './core/router.js';
import { useStudioCreatorProfile } from './studioCreatorProfile.js';
import { handleCooldownRemainingDays } from './useHandleAvailability.js';

export function AccountSettingsProfileSection({
  onSaved,
  onHandleChanged,
}: {
  onSaved?: () => void;
  onHandleChanged?: (handle: string) => void;
}) {
  const { t } = useTranslation();
  const {
    me,
    status,
    handleInput,
    nameInput,
    bioInput,
    avatarMode,
    availability,
    checkingAvailability,
    message,
    setHandleInput,
    setNameInput,
    setBioInput,
    setAvatarMode,
    onClaim,
    onSaveDetails,
    refusalCopy,
  } = useStudioCreatorProfile();

  const [confirmingRename, setConfirmingRename] = useState(false);

  if (status === 'loading') {
    return <p className="creator-profile-editor-quiet">{t('creatorProfile.loading')}</p>;
  }
  if (status === 'error') {
    return <p className="creator-profile-editor-quiet studio-error">{t('creatorProfile.error')}</p>;
  }

  const hasHandle = Boolean(me?.handle);
  const cooldownDays = hasHandle ? handleCooldownRemainingDays(me?.handleChangedAt) : 0;
  const normalizedInput = handleInput.trim().toLowerCase();
  const handleUnchanged = hasHandle && normalizedInput === me?.handle;
  const canSubmitHandle =
    status !== 'saving' &&
    cooldownDays === 0 &&
    Boolean(normalizedInput) &&
    !handleUnchanged &&
    !checkingAvailability &&
    availability?.available === true;

  const previewHandle = (me?.handle ?? '').toLowerCase();
  const previewName = (nameInput.trim() || me?.profileName || previewHandle || t('settingsModal.tabProfile')).trim();
  const previewLetter = previewName.charAt(0).toUpperCase() || '?';
  const showGoogleAvatar = avatarMode === 'google' && Boolean(me?.picture);

  const handleSave = async (event: FormEvent) => {
    const ok = await onSaveDetails(event);
    if (ok) onSaved?.();
  };

  const handleClaimOrRename = async (event: FormEvent) => {
    const previous = me?.handle;
    const next = await onClaim(event);
    if (!next?.handle) return;
    setConfirmingRename(false);
    if (next.handle !== previous) onHandleChanged?.(next.handle);
    else onSaved?.();
  };

  const renderAvailability = () => {
    if (cooldownDays > 0) {
      return (
        <span className="settings-handle-chip is-locked" role="status" data-testid="settings-handle-cooldown">
          {t('settingsModal.handleCooldownDays', { days: cooldownDays })}
        </span>
      );
    }
    if (checkingAvailability) {
      return (
        <span className="settings-handle-chip is-checking" role="status">
          {t('settingsModal.handleChecking')}
        </span>
      );
    }
    if (availability?.available) {
      return (
        <span className="settings-handle-chip is-available" role="status">
          {t('creatorProfile.available')}
        </span>
      );
    }
    if (availability && !availability.available) {
      const reason = availability.reason ?? 'taken';
      const label = reason === 'invalid' ? t('settingsModal.handleInvalidFormat') : refusalCopy(reason);
      return (
        <span className="settings-handle-chip is-error" role="alert">
          {label}
        </span>
      );
    }
    return null;
  };

  return (
    <div className="settings-profile-layout">
      {!hasHandle ? (
        <section
          className="settings-card settings-card--highlight"
          aria-label={t('settingsModal.claimFirstTitle')}
          data-testid="settings-handle-blocked"
        >
          <h3 className="settings-card-title">{t('settingsModal.claimFirstTitle')}</h3>
          <p className="settings-card-desc">{t('settingsModal.claimFirstDesc')}</p>
          <form className="creator-profile-form" onSubmit={(event) => void handleClaimOrRename(event)}>
            <label className="creator-profile-field">
              <span>{t('creatorProfile.handleLabel')}</span>
              <div className="settings-handle-input-row">
                <span className="settings-handle-prefix" aria-hidden="true">
                  gamedev.pl/
                </span>
                <input
                  className="creator-profile-input"
                  value={handleInput}
                  onChange={(event) => setHandleInput(event.target.value.toLowerCase())}
                  autoComplete="username"
                  spellCheck={false}
                  maxLength={24}
                  placeholder="marta_dev"
                  required
                />
              </div>
              <span className="creator-profile-hint">{t('settingsModal.handleFormatRule')}</span>
              {renderAvailability()}
            </label>
            <div className="creator-profile-form-actions">
              <button
                type="submit"
                className="primary-btn"
                data-testid="settings-claim-handle-btn"
                disabled={!canSubmitHandle}
              >
                {t('avatarMenu.claimHandle')}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section
        className={`settings-card${!hasHandle ? ' is-disabled' : ''}`}
        aria-label={t('settingsModal.profileDetailsTitle')}
      >
        <div className="settings-profile-preview" aria-label={t('creatorProfile.previewAria')}>
          {showGoogleAvatar ? (
            <img className="creator-profile-preview-avatar" src={me!.picture!} alt="" width={44} height={44} />
          ) : (
            <span className="creator-profile-preview-letter" aria-hidden="true">
              {previewLetter}
            </span>
          )}
          <div className="creator-profile-preview-meta">
            <p className="creator-profile-preview-name">{previewName}</p>
            {hasHandle ? (
              <>
                <p className="creator-profile-preview-handle">@{previewHandle}</p>
                <p className="creator-profile-preview-path">gamedev.pl/{previewHandle}</p>
              </>
            ) : null}
          </div>
          {me?.handle ? (
            <a className="creator-profile-text-link settings-preview-link" href={creatorPath(me.handle)}>
              {t('creatorProfile.viewPublic')}
            </a>
          ) : null}
        </div>

        {!hasHandle ? <p className="settings-disabled-note">{t('settingsModal.detailsLockedHint')}</p> : null}

        <form className="creator-profile-form" onSubmit={(event) => void handleSave(event)}>
          <label className="creator-profile-field">
            <span>{t('creatorProfile.nameLabel')}</span>
            <input
              className="creator-profile-input"
              value={nameInput}
              onChange={(event) => setNameInput(event.target.value)}
              maxLength={40}
              disabled={!hasHandle || status === 'saving'}
              required
            />
          </label>
          <label className="creator-profile-field">
            <span>{t('creatorProfile.bioLabel')}</span>
            <textarea
              className="creator-profile-input creator-profile-bio-input"
              value={bioInput}
              onChange={(event) => setBioInput(event.target.value)}
              maxLength={280}
              rows={2}
              disabled={!hasHandle || status === 'saving'}
            />
          </label>
          <fieldset className="creator-profile-avatar-field" disabled={!hasHandle || status === 'saving'}>
            <legend>{t('creatorProfile.avatarLabel')}</legend>
            <label>
              <input
                type="radio"
                name="settingsAvatarMode"
                checked={avatarMode === 'google'}
                onChange={() => setAvatarMode('google')}
                disabled={!hasHandle || !me?.picture}
              />{' '}
              {t('creatorProfile.avatarGoogle')}
            </label>
            <label>
              <input
                type="radio"
                name="settingsAvatarMode"
                checked={avatarMode === 'letter'}
                onChange={() => setAvatarMode('letter')}
              />{' '}
              {t('creatorProfile.avatarLetter')}
            </label>
          </fieldset>

          {hasHandle ? (
            <div className="settings-profile-save-bar" data-testid="settings-profile-save-bar">
              <button type="submit" className="primary-btn" disabled={status === 'saving'}>
                {t('settingsModal.saveChanges')}
              </button>
            </div>
          ) : null}
        </form>
      </section>

      {hasHandle ? (
        <section
          className="settings-card settings-card--handle"
          aria-label={t('settingsModal.changeHandleTitle')}
          data-testid="settings-handle-change-section"
        >
          <h3 className="settings-card-title">{t('settingsModal.changeHandleTitle')}</h3>
          <p className="settings-card-desc settings-handle-warning">{t('creatorProfile.renameWarning')}</p>
          <form
            className="creator-profile-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!confirmingRename) {
                if (canSubmitHandle) setConfirmingRename(true);
                return;
              }
              void handleClaimOrRename(event);
            }}
          >
            <label className="creator-profile-field">
              <span>{t('creatorProfile.handleLabel')}</span>
              <div className="settings-handle-input-row">
                <span className="settings-handle-prefix" aria-hidden="true">
                  gamedev.pl/
                </span>
                <input
                  className="creator-profile-input"
                  value={handleInput}
                  onChange={(event) => {
                    setConfirmingRename(false);
                    setHandleInput(event.target.value.toLowerCase());
                  }}
                  autoComplete="username"
                  spellCheck={false}
                  maxLength={24}
                  disabled={cooldownDays > 0 || status === 'saving'}
                  required
                />
              </div>
              <span className="creator-profile-hint">{t('settingsModal.handleFormatRule')}</span>
              {renderAvailability()}
            </label>

            {confirmingRename ? (
              <div className="settings-handle-confirm" role="alert">
                <p>
                  {t('settingsModal.confirmHandleChange', {
                    oldHandle: me?.handle,
                    newHandle: normalizedInput,
                  })}
                </p>
                <div className="creator-profile-form-actions">
                  <button type="submit" className="primary-btn" disabled={!canSubmitHandle}>
                    {t('settingsModal.confirmHandleBtn')}
                  </button>
                  <button type="button" className="secondary-btn" onClick={() => setConfirmingRename(false)}>
                    {t('studioPanel.overview.cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="creator-profile-form-actions">
                <button type="submit" className="secondary-btn" disabled={!canSubmitHandle}>
                  {t('settingsModal.changeHandleBtn')}
                </button>
              </div>
            )}
          </form>
        </section>
      ) : null}

      {message ? (
        <p className="creator-profile-message" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
