import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { StudioMode } from '@gamedevpl/contract';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { AvatarAccountMenu } from '../../AvatarAccountMenu.js';
import { LanguageSwitcher } from '../../LanguageSwitcher.js';
import { Mascot } from '../../Mascot.js';
import { NotificationBell } from '../../NotificationBell.js';
import { PixelIcon } from '../../PixelIcon.js';
import { studioModeItems } from './studioModes.js';
import type { StudioPublishSnapshot } from './studioPublishState.js';
import type { StudioNextStep, StudioStatusAction } from './studioNextStep.js';
import { StudioStatusPill } from './StudioStatusPill.js';
import { useAskOwnerToSubmit } from './useAskOwnerToSubmit.js';
import './studio-bar.css';

export function StudioHeader({
  title,
  slug,
  hasSlug,
  canCode,
  isOwner,
  mode,
  onModeChange,
  snapshot,
  nextStep,
  onStatusAction,
  submitEnabled,
  submitDisabledReason,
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
  onOpenCommandPalette,
}: {
  title: string;
  slug?: string;
  hasSlug: boolean;
  canCode: boolean;
  isOwner: boolean;
  mode: StudioMode;
  onModeChange: (next: StudioMode) => void;
  snapshot: StudioPublishSnapshot;
  nextStep: StudioNextStep;
  onStatusAction: (action: StudioStatusAction) => void;
  submitEnabled: boolean;
  submitDisabledReason?: string | null;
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
  onOpenCommandPalette?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [narrowLang, setNarrowLang] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1300);
  const modeItems = studioModeItems({ hasSlug, canCode });
  const modesRef = useRef<HTMLElement>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setNarrowLang(window.innerWidth < 1300);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useLayoutEffect(() => {
    const nav = modesRef.current;
    if (!nav || isCompact) {
      setIndicator(null);
      return;
    }
    const measure = () => {
      const active = nav.querySelector<HTMLButtonElement>('.studio-mode-btn.is-active');
      if (!active || active.offsetWidth === 0) {
        setIndicator(null);
        return;
      }
      setIndicator({ left: active.offsetLeft, width: active.offsetWidth });
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(nav);
    return () => observer?.disconnect();
  }, [mode, isCompact, i18n.language]);

  const handleModeKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const available = modeItems.filter((item) => item.available).map((item) => item.mode);
    const idx = available.indexOf(mode);
    if (idx < 0) return;
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % available.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + available.length) % available.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = available.length - 1;
    if (nextIdx < 0) return;
    event.preventDefault();
    const nextMode = available[nextIdx]!;
    onModeChange(nextMode);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="studio-mode-${nextMode}"]`)?.focus();
  };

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

  const askOwner = useAskOwnerToSubmit(slug);
  const askBusy = askOwner.state === 'sending' || askOwner.state === 'sent';
  const askLabel = t(`studioShell.askOwner.${askOwner.state}`);
  const playFullLabel = snapshot.catalogLive ? t('studioShell.playPublic') : t('studioShell.playGame');
  const submitFullLabel = t('studioShell.submitForReview');
  const submitTitle = !submitEnabled && submitDisabledReason ? submitDisabledReason : submitFullLabel;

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
          <>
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
          </>
        )}

        <span className="studio-game-title" title={title}>
          {title}
        </span>

        <StudioStatusPill
          tone={snapshot.tone}
          full={statusText.full}
          short={statusText.short}
          step={nextStep}
          actionDisabled={nextStep.action === 'ask_owner' && askBusy}
          actionLabel={nextStep.action === 'ask_owner' ? askLabel : undefined}
          onAction={(action) => (action === 'ask_owner' ? void askOwner.ask() : onStatusAction(action))}
        />

        {!isOwner ? (
          <span className="studio-role-pill" title={t('studioShell.roleEditor')} data-testid="studio-editor-pill">
            <span className="studio-role-full">{t('studioShell.roleEditor')}</span>
            <span className="studio-role-short">{t('studioShell.roleEditorShort')}</span>
          </span>
        ) : null}
      </div>

      {!isCompact ? (
        <nav
          ref={modesRef}
          className={`studio-modes${indicator ? ' has-indicator' : ''}`}
          role="tablist"
          aria-label={t('studioShell.modesAria')}
          onKeyDown={handleModeKeyDown}
        >
          {indicator ? (
            <span
              className="studio-modes-indicator"
              aria-hidden="true"
              style={{ transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }}
            />
          ) : null}
          {modeItems.map((item) => (
            <button
              key={item.mode}
              type="button"
              role="tab"
              aria-selected={mode === item.mode}
              tabIndex={mode === item.mode ? 0 : -1}
              disabled={!item.available}
              title={item.available ? undefined : t('studioShell.editAvailableAfterFirstBuild')}
              className={`studio-mode-btn${mode === item.mode ? ' is-active' : ''}`}
              data-testid={`studio-mode-${item.mode}`}
              onClick={() => onModeChange(item.mode)}
            >
              {t(item.labelKey)}
            </button>
          ))}
        </nav>
      ) : null}

      <div className="studio-bar-right">
        {!isCompact && onOpenCommandPalette ? (
          <button
            type="button"
            className="studio-cmd-trigger"
            data-testid="studio-cmd-trigger"
            aria-label={t('studioShell.commandPaletteTitle')}
            title={`${t('studioShell.commandPaletteTitle')} (⌘K / Ctrl+K)`}
            onClick={onOpenCommandPalette}
          >
            <PixelIcon name="search" size={12} />
            <kbd>⌘K</kbd>
          </button>
        ) : null}

        {nextStep.action === 'ask_owner' ? (
          <button
            type="button"
            className="studio-btn is-submit"
            disabled={askBusy}
            aria-label={askLabel}
            title={askLabel}
            data-testid="studio-ask-owner-btn"
            onClick={() => void askOwner.ask()}
          >
            <PixelIcon name={askOwner.state === 'sent' ? 'check' : 'sparkle'} size={12} />
            <span className="studio-btn-full">{askLabel}</span>
            <span className="studio-btn-short">
              {askOwner.state === 'sent' ? t('studioShell.askOwner.sentShort') : t('studioShell.askOwner.short')}
            </span>
          </button>
        ) : !isOwner ? (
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
            title={submitTitle}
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
