import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import './studio-hub.css';
import { Mascot } from '../../Mascot.js';
import { StudioIcon } from './StudioIcon.js';

function StudioHandArrow() {
  return (
    <svg className="studio-hub-arrow" viewBox="0 0 42 26" width="36" height="22" fill="none" aria-hidden="true">
      <path d="M3 4 C 10 18, 22 21, 37 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path
        d="M31 13 L 38 19 L 30 23"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Studio entry hub for signed-out visitors and empty shelves.
export function StudioEntryHub({
  mode,
  onSignIn,
  onCreateGame,
  onConnectCli,
  onBackHome,
  inviteInboxes,
}: {
  mode: 'signedOut' | 'empty';
  onSignIn?: () => void;
  onCreateGame: () => void;
  onConnectCli: () => void;
  onBackHome: () => void;
  inviteInboxes?: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <div className="studio-hub">
      <div className="studio-hub-glow" aria-hidden="true" />

      <div className="studio-hub-grid">
        <div className="studio-hub-hero-shell">
          <span className="studio-hub-sticker studio-hub-sticker--turq" aria-hidden="true">
            {t('studioPanel.hub.sticker')}
          </span>
          <header className="studio-hub-hero">
            <div className="studio-hub-hero-top">
              <p className="studio-kicker">{t('studioPanel.kicker')}</p>
              <button type="button" className="studio-home-link" onClick={onBackHome}>
                <StudioIcon name="undo" size={12} /> {t('studioPanel.backHome')}
              </button>
            </div>
            <h1 className="studio-hub-headline">{t('studioPanel.hub.headline')}</h1>
            <p className="studio-hub-subhead">
              {mode === 'signedOut' ? t('studioPanel.signInHint') : t('studioPanel.hub.subhead')}
            </p>

            <div className="studio-hub-cta-block">
              <span className="studio-hub-hand" aria-hidden="true">
                <span>{t('studioPanel.hub.startHereNote')}</span>
                <StudioHandArrow />
              </span>
              <div className="studio-hub-actions">
                {mode === 'signedOut' ? (
                  <button type="button" className="primary-btn studio-hub-primary" onClick={onSignIn}>
                    <StudioIcon name="user" size={14} /> {t('studioPanel.hub.signInCta')}
                  </button>
                ) : (
                  <button type="button" className="primary-btn studio-hub-primary" onClick={onCreateGame}>
                    <StudioIcon name="sparkle" size={14} /> {t('studioPanel.hub.buildNew')}
                  </button>
                )}
                <button type="button" className="secondary-btn studio-hub-secondary" onClick={onConnectCli}>
                  <StudioIcon name="code" size={13} /> {t('studioPanel.hub.connectCli')}
                </button>
              </div>
            </div>
          </header>
        </div>

        <aside className="studio-hub-preview-shell" aria-hidden="true">
          <span className="studio-hub-sticker studio-hub-sticker--yellow">{t('studioPanel.hub.previewSticker')}</span>
          <span className="studio-hub-mascot">
            <span className="studio-hub-bang">!</span>
            <Mascot emotion="happy" size={44} />
          </span>

          <div className="studio-hub-preview">
            <div className="studio-hub-preview-tabs">
              <span className="is-active">{t('studioPanel.hub.previewTabPlay')}</span>
              <span>{t('studioPanel.hub.previewTabEdit')}</span>
              <span>{t('studioPanel.hub.previewTabPublish')}</span>
            </div>
            <div className="studio-hub-preview-body">
              <div className="studio-hub-preview-stage">
                <span className="studio-hub-preview-hud">60 FPS · LIVE</span>
                <div className="studio-hub-preview-horizon" />
                <div className="studio-hub-preview-ship" />
              </div>
              <div className="studio-hub-preview-thread">
                <div className="studio-hub-msg is-user">{t('studioPanel.hub.previewMsg1')}</div>
                <div className="studio-hub-msg is-agent">
                  <StudioIcon name="check" size={11} /> {t('studioPanel.hub.previewMsg2')}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <div className="studio-hub-bento">
        <div className="studio-hub-feature">
          <span className="studio-hub-feature-dot is-turq" aria-hidden="true" />
          <h2>{t('studioPanel.hub.feature1Title')}</h2>
          <p>{t('studioPanel.hub.feature1Detail')}</p>
        </div>
        <div className="studio-hub-feature">
          <span className="studio-hub-feature-dot is-blue" aria-hidden="true" />
          <h2>{t('studioPanel.hub.feature2Title')}</h2>
          <p>{t('studioPanel.hub.feature2Detail')}</p>
        </div>
        <div className="studio-hub-feature">
          <span className="studio-hub-feature-dot is-amber" aria-hidden="true" />
          <h2>{t('studioPanel.hub.feature3Title')}</h2>
          <p>{t('studioPanel.hub.feature3Detail')}</p>
        </div>

        <div className="studio-hub-start-card">
          <div className="studio-hub-start-head">
            <StudioIcon name="sparkle" size={13} /> {t('studioPanel.hub.startProjectTitle')}
          </div>
          <button
            type="button"
            className="studio-hub-start-row"
            onClick={mode === 'signedOut' ? onSignIn : onCreateGame}
          >
            <StudioIcon name="sparkle" size={14} />
            <span>
              <strong>{t('studioPanel.hub.fromWebTitle')}</strong>
              <small>{t('studioPanel.hub.fromWebDetail')}</small>
            </span>
          </button>
          <button type="button" className="studio-hub-start-row" onClick={onConnectCli}>
            <StudioIcon name="code" size={14} />
            <span>
              <strong>{t('studioPanel.hub.fromCliTitle')}</strong>
              <small>{t('studioPanel.hub.fromCliDetail')}</small>
            </span>
          </button>
        </div>
      </div>

      {inviteInboxes ? <div className="studio-hub-invites">{inviteInboxes}</div> : null}
    </div>
  );
}
