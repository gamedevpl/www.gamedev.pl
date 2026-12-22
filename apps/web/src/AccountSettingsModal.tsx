import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { SettingsSection } from '@gamedevpl/contract';
import { AccountSettingsLegacyBody } from './AccountSettingsLegacyBody.js';
import { AccountSettingsModalBody } from './AccountSettingsModalBody.js';
import { useAuth } from './AuthContext.js';
import { isStudioV3Enabled } from './surfaces/studio/useStudioV3Flag.js';
import { useModalFocusTrap } from './useModalFocusTrap.js';
import { recordSettingsModalOpened, recordSettingsSectionOpened } from './visitTelemetry.js';
import './settings-modal.css';

export function AccountSettingsModal({
  isOpen,
  onClose,
  initialSection = 'profile',
  onProfileSaved,
  onHandleChanged,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialSection?: SettingsSection;
  onProfileSaved?: () => void;
  onHandleChanged?: (handle: string) => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const unified = isStudioV3Enabled(user);
  const headingId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [keysMounted, setKeysMounted] = useState(initialSection === 'keys');

  useModalFocusTrap(isOpen, cardRef, onClose, '.account-delete-dialog');

  useEffect(() => {
    if (!isOpen) return;
    recordSettingsModalOpened('account_settings');
    if (!unified) return;
    setSection(initialSection);
    setKeysMounted(initialSection === 'keys');
    recordSettingsSectionOpened(initialSection);
  }, [isOpen, initialSection, unified]);

  if (!isOpen) return null;

  const selectSection = (next: SettingsSection) => {
    setSection(next);
    if (next === 'keys') setKeysMounted(true);
    recordSettingsSectionOpened(next);
  };

  return createPortal(
    <div className="modal-backdrop claim-handle-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={cardRef}
        className={`claim-handle-modal-card account-settings-modal-card${unified ? ' account-settings-modal-card--unified' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="modal-close-btn" onClick={onClose} aria-label={t('studioPanel.close')}>
          &times;
        </button>
        <header className="claim-handle-modal-head">
          <h2 id={headingId}>{t('creatorProfile.accountSettings')}</h2>
        </header>
        {unified ? (
          <AccountSettingsModalBody
            section={section}
            keysMounted={keysMounted}
            headingId={headingId}
            onSelectSection={selectSection}
            onProfileSaved={onProfileSaved}
            onHandleChanged={onHandleChanged}
          />
        ) : (
          <AccountSettingsLegacyBody headingId={headingId} />
        )}
      </div>
    </div>,
    document.body,
  );
}
