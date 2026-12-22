import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { AvatarAccountMenu } from '../../AvatarAccountMenu.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { Mascot } from '../../Mascot.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import './studio-v3-bar.css';

export function StudioV3Header({
  title,
  hasSlug,
  isOwner,
  mode,
  onModeChange,
  snapshot,
  submitEnabled,
  submitBusy,
  onClickSubmit,
  onClickPlayPublic,
  shareSlot,
  onHome,
  onStudio,
  onOpenMobileDrawer,
  drawerHasBadge,
  isCompact,
  onNavigate,
}: {
  title: string;
  hasSlug: boolean;
  isOwner: boolean;
  mode: StudioMode;
  onModeChange: (next: StudioMode) => void;
  snapshot: StudioPublishSnapshot;
  submitEnabled: boolean;
  submitBusy: boolean;
  onClickSubmit: () => void;
  onClickPlayPublic: () => void;
  shareSlot: ReactNode;
  onHome: () => void;
  onStudio: () => void;
  onOpenMobileDrawer: () => void;
  drawerHasBadge: boolean;
  isCompact: boolean;
  onNavigate: (path: string) => void;
}) {
  const { t } = useTranslation();
  const [narrowLang, setNarrowLang] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1300);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setNarrowLang(window.innerWidth < 1300);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  const statusText = (() => {
    switch (snapshot.kind) {
      case 'handle_required':
        return { full: t('studioV3.statusHandleRequired'), short: t('studioV3.statusHandleRequiredShort') };
      case 'publishing':
        return { full: t('studioV3.statusPublishing'), short: t('studioV3.statusPublishing') };
      case 'awaiting_operator':
        return { full: t('studioV3.statusAwaitingOperator'), short: t('studioV3.statusAwaitingOperator') };
      case 'full_gate_running':
        return { full: t('studioV3.statusGateRunning'), short: t('studioV3.statusGateRunning') };
      case 'preview_green':
        return {
          full: snapshot.draftTag
            ? t('studioV3.statusPreviewGreenTag', { tag: snapshot.draftTag })
            : t('studioV3.statusPreviewGreen'),
          short: t('studioV3.statusPreviewGreen'),
        };
      case 'live_and_draft':
        return { full: t('studioV3.statusLiveAndDraft'), short: t('studioV3.statusLiveAndDraftShort') };
      case 'published':
        return {
          full: snapshot.liveTag
            ? t('studioManage.publishedWithTag', { tag: snapshot.liveTag })
            : t('studioManage.publishedNoTag'),
          short: t('studioManage.publishedNoTag'),
        };
      case 'needs_changes':
        return { full: t('studioV3.statusNeedsChanges'), short: t('studioV3.statusNeedsChanges') };
      case 'building':
        return { full: t('studioV3.statusBuilding'), short: t('studioV3.statusBuilding') };
      default:
        return { full: t('studioManage.draftStatus'), short: t('studioManage.draftStatus') };
    }
  })();

  const playFullLabel = snapshot.catalogLive ? t('studioV3.playPublic') : t('studioV3.playGame');
  const submitFullLabel = t('studioV3.submitForReview');

  return (
    <header className="studio-v3-bar" data-testid="studio-v3-header">
      <div className="studio-v3-bar-left">
        {isCompact ? (
          <button
            type="button"
            className="studio-v3-drawer-btn"
            aria-label={t('studioV3.openDrawer')}
            data-testid="studio-v3-drawer-open"
            onClick={onOpenMobileDrawer}
          >
            <PixelIcon name="menu" size={16} />
            {drawerHasBadge ? <span className="studio-v3-dot" aria-hidden="true" /> : null}
          </button>
        ) : (
          <a
            href="/"
            className="studio-v3-brand"
            aria-label="gamedev.pl"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              onHome();
            }}
          >
            <Mascot className="mascot--logo" emotion="idle" size={26} title="gamedev.pl" />
            <span className="studio-v3-wordmark">
              gamedev<span className="turquoise">.pl</span>
            </span>
          </a>
        )}

        <span className="studio-v3-game-title" title={title}>
          {title}
        </span>

        <span
          className={`studio-v3-status-pill is-${snapshot.tone}`}
          title={statusText.full}
          data-testid="studio-v3-status-pill"
        >
          <span className="studio-v3-status-dot" aria-hidden="true" />
          <span className="studio-v3-status-full">{statusText.full}</span>
          <span className="studio-v3-status-short">{statusText.short}</span>
        </span>

        {!isOwner ? (
          <span className="studio-v3-role-pill" title={t('studioV3.roleEditor')} data-testid="studio-v3-editor-pill">
            <span className="studio-v3-role-full">{t('studioV3.roleEditor')}</span>
            <span className="studio-v3-role-short">{t('studioV3.roleEditorShort')}</span>
          </span>
        ) : null}
      </div>

      {!isCompact ? (
        <nav className="studio-v3-modes" role="tablist" aria-label={t('studioV3.modesAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'build'}
            className={`studio-v3-mode-btn${mode === 'build' ? ' is-active' : ''}`}
            data-testid="studio-v3-mode-build"
            onClick={() => onModeChange('build')}
          >
            {t('studioV3.modeBuild')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'edit'}
            disabled={!hasSlug}
            title={!hasSlug ? t('studioV3.editAvailableAfterFirstBuild') : undefined}
            className={`studio-v3-mode-btn${mode === 'edit' ? ' is-active' : ''}`}
            data-testid="studio-v3-mode-edit"
            onClick={() => onModeChange('edit')}
          >
            {t('studioV3.modeEdit')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manage'}
            className={`studio-v3-mode-btn${mode === 'manage' ? ' is-active' : ''}`}
            data-testid="studio-v3-mode-manage"
            onClick={() => onModeChange('manage')}
          >
            {t('studioV3.modeManage')}
          </button>
        </nav>
      ) : null}

      <div className="studio-v3-bar-right">
        {!isOwner ? (
          <span className="studio-v3-owner-publishes" data-testid="studio-v3-owner-publishes">
            {t('studioV3.ownerPublishes')}
          </span>
        ) : snapshot.kind === 'handle_required' ? (
          <button
            type="button"
            className="studio-v3-btn is-warning"
            data-testid="studio-v3-claim-handle-btn"
            onClick={() => openAccountSettings('profile')}
          >
            {t('avatarMenu.claimHandle')}
          </button>
        ) : (
          <button
            type="button"
            className="studio-v3-btn is-submit"
            disabled={!submitEnabled || submitBusy}
            aria-label={submitFullLabel}
            title={submitFullLabel}
            data-testid="studio-v3-submit-btn"
            onClick={onClickSubmit}
          >
            <PixelIcon name="sparkle" size={12} />
            <span className="studio-v3-btn-full">{submitFullLabel}</span>
            <span className="studio-v3-btn-short">{t('studioV3.submitShort')}</span>
          </button>
        )}

        {!isCompact && shareSlot ? <div className="studio-v3-share-wrap">{shareSlot}</div> : null}

        <button
          type="button"
          className="studio-v3-btn is-play"
          disabled={!snapshot.canPlayPublic}
          aria-label={playFullLabel}
          title={playFullLabel}
          data-testid="studio-v3-play-btn"
          onClick={onClickPlayPublic}
        >
          <PixelIcon name="play" size={12} />
          <span className="studio-v3-btn-full">{playFullLabel}</span>
          <span className="studio-v3-btn-short">{t('studioV3.playShort')}</span>
        </button>

        {!isCompact ? (
          <>
            <NotificationBell />
            <div className="studio-v3-lang-inline">
              <LanguageSwitcher />
            </div>
            <AvatarAccountMenu
              onStudio={onStudio}
              onOpenSettings={openAccountSettings}
              onNavigate={onNavigate}
              includeLanguage={narrowLang}
              compactTrigger
            />
          </>
        ) : null}
      </div>
    </header>
  );
}
