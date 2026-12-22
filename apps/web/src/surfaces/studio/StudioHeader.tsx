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
import './studio-bar.css';

export function StudioHeader({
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
        return { full: t('studioShell.statusHandleRequired'), short: t('studioShell.statusHandleRequiredShort') };
      case 'publishing':
        return { full: t('studioShell.statusPublishing'), short: t('studioShell.statusPublishing') };
      case 'awaiting_operator':
        return { full: t('studioShell.statusAwaitingOperator'), short: t('studioShell.statusAwaitingOperator') };
      case 'full_gate_running':
        return { full: t('studioShell.statusGateRunning'), short: t('studioShell.statusGateRunning') };
      case 'preview_green':
        return {
          full: snapshot.draftTag
            ? t('studioShell.statusPreviewGreenTag', { tag: snapshot.draftTag })
            : t('studioShell.statusPreviewGreen'),
          short: t('studioShell.statusPreviewGreen'),
        };
      case 'live_and_draft':
        return { full: t('studioShell.statusLiveAndDraft'), short: t('studioShell.statusLiveAndDraftShort') };
      case 'published':
        return {
          full: snapshot.liveTag
            ? t('studioManage.publishedWithTag', { tag: snapshot.liveTag })
            : t('studioManage.publishedNoTag'),
          short: t('studioManage.publishedNoTag'),
        };
      case 'needs_changes':
        return { full: t('studioShell.statusNeedsChanges'), short: t('studioShell.statusNeedsChanges') };
      case 'building':
        return { full: t('studioShell.statusBuilding'), short: t('studioShell.statusBuilding') };
      default:
        return { full: t('studioManage.draftStatus'), short: t('studioManage.draftStatus') };
    }
  })();

  const playFullLabel = snapshot.catalogLive ? t('studioShell.playPublic') : t('studioShell.playGame');
  const submitFullLabel = t('studioShell.submitForReview');

  return (
    <header className="studio-bar" data-testid="studio-header">
      <div className="studio-bar-left">
        {isCompact ? (
          <button
            type="button"
            className="studio-drawer-btn"
            aria-label={t('studioShell.openDrawer')}
            data-testid="studio-drawer-open"
            onClick={onOpenMobileDrawer}
          >
            <PixelIcon name="menu" size={16} />
            {drawerHasBadge ? <span className="studio-dot" aria-hidden="true" /> : null}
          </button>
        ) : (
          <a
            href="/"
            className="studio-brand"
            aria-label="gamedev.pl"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              onHome();
            }}
          >
            <Mascot className="mascot--logo" emotion="idle" size={26} title="gamedev.pl" />
            <span className="studio-wordmark">
              gamedev<span className="turquoise">.pl</span>
            </span>
          </a>
        )}

        <span className="studio-game-title" title={title}>
          {title}
        </span>

        <span
          className={`studio-status-pill is-${snapshot.tone}`}
          title={statusText.full}
          data-testid="studio-status-pill"
        >
          <span className="studio-status-dot" aria-hidden="true" />
          <span className="studio-status-full">{statusText.full}</span>
          <span className="studio-status-short">{statusText.short}</span>
        </span>

        {!isOwner ? (
          <span className="studio-role-pill" title={t('studioShell.roleEditor')} data-testid="studio-editor-pill">
            <span className="studio-role-full">{t('studioShell.roleEditor')}</span>
            <span className="studio-role-short">{t('studioShell.roleEditorShort')}</span>
          </span>
        ) : null}
      </div>

      {!isCompact ? (
        <nav className="studio-modes" role="tablist" aria-label={t('studioShell.modesAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'build'}
            className={`studio-mode-btn${mode === 'build' ? ' is-active' : ''}`}
            data-testid="studio-mode-build"
            onClick={() => onModeChange('build')}
          >
            {t('studioShell.modeBuild')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'edit'}
            disabled={!hasSlug}
            title={!hasSlug ? t('studioShell.editAvailableAfterFirstBuild') : undefined}
            className={`studio-mode-btn${mode === 'edit' ? ' is-active' : ''}`}
            data-testid="studio-mode-edit"
            onClick={() => onModeChange('edit')}
          >
            {t('studioShell.modeEdit')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manage'}
            className={`studio-mode-btn${mode === 'manage' ? ' is-active' : ''}`}
            data-testid="studio-mode-manage"
            onClick={() => onModeChange('manage')}
          >
            {t('studioShell.modeManage')}
          </button>
        </nav>
      ) : null}

      <div className="studio-bar-right">
        {!isOwner ? (
          <span className="studio-owner-publishes" data-testid="studio-owner-publishes">
            {t('studioShell.ownerPublishes')}
          </span>
        ) : snapshot.kind === 'handle_required' ? (
          <button
            type="button"
            className="studio-btn is-warning"
            data-testid="studio-claim-handle-btn"
            onClick={() => openAccountSettings('profile')}
          >
            {t('avatarMenu.claimHandle')}
          </button>
        ) : (
          <button
            type="button"
            className="studio-btn is-submit"
            disabled={!submitEnabled || submitBusy}
            aria-label={submitFullLabel}
            title={submitFullLabel}
            data-testid="studio-submit-btn"
            onClick={onClickSubmit}
          >
            <PixelIcon name="sparkle" size={12} />
            <span className="studio-btn-full">{submitFullLabel}</span>
            <span className="studio-btn-short">{t('studioShell.submitShort')}</span>
          </button>
        )}

        {!isCompact && shareSlot ? <div className="studio-share-wrap">{shareSlot}</div> : null}

        <button
          type="button"
          className="studio-btn is-play"
          disabled={!snapshot.canPlayPublic}
          aria-label={playFullLabel}
          title={playFullLabel}
          data-testid="studio-play-btn"
          onClick={onClickPlayPublic}
        >
          <PixelIcon name="play" size={12} />
          <span className="studio-btn-full">{playFullLabel}</span>
          <span className="studio-btn-short">{t('studioShell.playShort')}</span>
        </button>

        {!isCompact ? (
          <>
            <NotificationBell />
            <div className="studio-lang-inline">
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
