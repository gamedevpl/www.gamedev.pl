import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBuildTag } from '../../buildBarModel.js';
import type { GameHealth } from '../../healthApi.js';
import { StudioIcon } from './StudioIcon.js';
import type { StudioScorecard } from '../../studioApi.js';
import { playPath } from '../../core/router.js';
import { isStudioGamePublished, isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import { recordStudioDetailsPaneOpened } from '../../visitTelemetry.js';
import { DraftShareControl } from './DraftShareControl.js';
import { StudioDetailsBuildProgress } from './StudioDetailsBuildProgress.js';
import { StudioDetailsMedia } from './StudioDetailsMedia.js';
import { StudioLandingPanel } from './StudioLandingPanel.js';
import { StudioManageOverview } from './StudioManageOverview.js';
import { StudioManageSettings } from './StudioManageSettings.js';
import { StudioMenuBadge } from './StudioMenuBadge.js';
import type { StudioMenuSignals } from './studioMenuSignals.js';
import { StudioMembersPanel } from './StudioMembersPanel.js';
import { StatsSection } from './StudioStatsSection.js';
import { StudioTransferPanel } from './StudioTransferPanel.js';
import { detailsPaneForManageTab, manageTabItems, type StudioManageTab } from './studioManageTabs.js';
import './studio-manage.css';

export type { StudioManageTab };

export function StudioManagePanel({
  game,
  cover,
  newerNumber = null,
  mediaToken,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  activeTab,
  signals = {},
  onTabChange,
  onClose,
  onDaysChange,
  onOpenPlaytest,
  onSelectPreviewVersion,
  activePreviewVersion,
  playingVersion,
  onReverted,
  onNavigate,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
  onLeftGame,
  standalone = false,
}: {
  game: StudioShelfGame;
  cover?: string;
  // The version ahead of the public one, when there is one.
  newerNumber?: number | null;
  mediaToken?: string;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  activeTab: StudioManageTab;
  signals?: StudioMenuSignals['manage'];
  onTabChange: (tab: StudioManageTab) => void;
  onClose?: () => void;
  onDaysChange: (days: number) => void;
  onOpenPlaytest: () => void;
  onSelectPreviewVersion?: (version: string | null) => void;
  activePreviewVersion?: string | null;
  playingVersion?: string | null;
  onReverted?: (result: { version: string; token?: string; roundOpened?: number }) => void;
  onPlay?: () => void;
  onNavigate?: (path: string) => void;
  onDraftSharedChange?: (shared: boolean) => void;
  onUnpublished: () => void;
  onRemoved: (token: string) => void | Promise<void>;
  onLeftGame?: () => void;
  standalone?: boolean;
}) {
  const { t } = useTranslation();
  const tablistRef = useRef<HTMLDivElement>(null);
  const publishedJob = isStudioGamePublished(game);
  const catalogLive = isStudioGameShelfLive(game);
  const isOwner = game.viewerRole !== 'editor';
  const shotToken = mediaToken ?? game.token;
  const showBuild = game.lastKnownStatus !== 'abandoned';
  const hasSlug = Boolean(game.slug && showBuild);
  const canRemove = isOwner && showBuild && (!publishedJob || catalogLive);
  const showStats = Boolean(catalogLive && game.slug);

  const tabs = manageTabItems(game);

  const resolvedTab = tabs.some((entry) => entry.id === activeTab) ? activeTab : 'overview';

  useEffect(() => {
    recordStudioDetailsPaneOpened(detailsPaneForManageTab(resolvedTab));
    tablistRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [resolvedTab]);

  const previewTag = formatBuildTag(activePreviewVersion);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((entry) => entry.id === resolvedTab);
    if (index < 0) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = tabs[nextIndex]!;
    onTabChange(target.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="studio-manage-tab-${target.id}"]`)?.focus();
  };

  const active = tabs.find((entry) => entry.id === resolvedTab);
  const sectionName = active ? t(active.labelKey) : undefined;

  return (
    <div className={`studio-manage-shell${standalone ? ' is-standalone' : ''}`} data-testid="studio-manage-panel">
      <div className="studio-manage-header">
        <div
          className="studio-manage-tablist"
          ref={tablistRef}
          role="tablist"
          aria-label={t('studioShell.modeManage')}
          onKeyDown={handleTabKeyDown}
        >
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={resolvedTab === entry.id}
              tabIndex={resolvedTab === entry.id ? 0 : -1}
              className={`studio-manage-tab${resolvedTab === entry.id ? ' is-active' : ''}`}
              title={signals[entry.id]?.text}
              data-testid={`studio-manage-tab-${entry.id}`}
              onClick={() => onTabChange(entry.id)}
            >
              {t(entry.labelKey)}
              <StudioMenuBadge signal={signals[entry.id]} />
            </button>
          ))}
        </div>
        {onClose ? (
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label={t('studioPanel.close')}>
            <StudioIcon name="close" size={14} />
          </button>
        ) : null}
      </div>

      <div
        className="studio-manage-body"
        role="tabpanel"
        aria-label={sectionName}
        data-testid={`studio-manage-pane-${resolvedTab}`}
      >
        {resolvedTab === 'overview' ? null : <h2 className="studio-sr-only">{sectionName}</h2>}
        {resolvedTab === 'overview' ? (
          <StudioManageOverview
            game={game}
            cover={cover}
            newerNumber={newerNumber}
            onOpenGamePage={game.slug && onNavigate ? () => onNavigate(playPath(game.slug!)) : undefined}
            isOwner={isOwner}
            catalogLive={catalogLive}
            showBuild={showBuild}
            health={health}
            days={days}
            healthDays={healthDays}
            scorecard={scorecard}
            onDaysChange={onDaysChange}
            onOpenPlaytest={onOpenPlaytest}
            onOpenVersions={() => onTabChange('versions')}
            onOpenStats={() => onTabChange('stats')}
          />
        ) : null}

        {resolvedTab === 'stats' && showStats ? (
          <div className="studio-manage-stats-full" data-testid="studio-manage-stats-tab">
            <StatsSection
              game={game}
              health={health}
              days={days}
              healthDays={healthDays}
              truncated={truncated}
              scorecard={scorecard}
              onDaysChange={onDaysChange}
              hideImprovements
            />
          </div>
        ) : null}

        {resolvedTab === 'versions' ? (
          <div className="studio-manage-stack">
            {activePreviewVersion && onSelectPreviewVersion ? (
              <div className="studio-manage-old-preview-banner" role="status">
                <span>{t('studioManage.viewingOldPreview', { tag: previewTag ?? activePreviewVersion })}</span>
                <button type="button" className="secondary-btn" onClick={() => onSelectPreviewVersion(null)}>
                  {t('studioManage.backToLatestPreview')}
                </button>
              </div>
            ) : null}
            <section className="studio-manage-card">
              {showBuild ? (
                <StudioDetailsBuildProgress
                  token={shotToken}
                  emptyLabel={t('studioPanel.rail.buildEmpty')}
                  onSelectPreviewVersion={onSelectPreviewVersion}
                  activePreviewVersion={activePreviewVersion}
                  playingVersion={playingVersion}
                  published={catalogLive}
                  publishedVersion={game.publishedVersion}
                  onReverted={onReverted}
                  isOwner={isOwner}
                />
              ) : (
                <p className="studio-manage-muted">{t('studioPanel.rail.buildEmpty')}</p>
              )}
            </section>
            <section className="studio-manage-card">
              <h3 className="studio-manage-card-title">{t('studioPanel.rail.media')}</h3>
              <StudioDetailsMedia token={shotToken} emptyLabel={t('studioPanel.rail.mediaEmpty')} />
            </section>
          </div>
        ) : null}

        {resolvedTab === 'landing' && game.slug ? (
          <div className="studio-manage-stack">
            {isOwner && hasSlug ? (
              <section className="studio-manage-card" data-testid="studio-manage-share">
                <DraftShareControl game={game} compact live={catalogLive} onSharedChange={onDraftSharedChange} />
              </section>
            ) : null}
            <section className="studio-manage-card">
              <StudioLandingPanel slug={game.slug} title={game.title} live={catalogLive} onNavigate={onNavigate} />
            </section>
          </div>
        ) : null}

        {resolvedTab === 'team' && game.slug ? (
          <div className="studio-manage-stack">
            <section className="studio-manage-card">
              <StudioMembersPanel slug={game.slug} onLeft={onLeftGame} />
            </section>
            {isOwner ? (
              <section className="studio-manage-card">
                <StudioTransferPanel slug={game.slug} />
              </section>
            ) : null}
          </div>
        ) : null}

        {resolvedTab === 'settings' ? (
          <StudioManageSettings
            game={game}
            publishedJob={publishedJob}
            catalogLive={catalogLive}
            canRemove={canRemove}
            onUnpublished={onUnpublished}
            onRemoved={onRemoved}
          />
        ) : null}
      </div>
    </div>
  );
}
