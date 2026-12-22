import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { openAccountSettings } from '../../accountSettingsBus.js';
import { formatBuildTag } from '../../buildBarModel.js';
import type { GameHealth } from '../../healthApi.js';
import { PixelIcon } from '../../PixelIcon.js';
import type { StudioScorecard } from '../../studioApi.js';
import { isStudioGamePublished, isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';
import { recordStudioDetailsPaneOpened } from '../../visitTelemetry.js';
import { StudioConnectGuide } from './StudioConnectGuide.js';
import { StudioDetailsBuildProgress } from './StudioDetailsBuildProgress.js';
import { StudioDetailsMedia } from './StudioDetailsMedia.js';
import { StudioLandingPanel } from './StudioLandingPanel.js';
import { StudioManageOverview } from './StudioManageOverview.js';
import { StudioManageSettings } from './StudioManageSettings.js';
import { StudioMembersPanel } from './StudioMembersPanel.js';
import { StatsSection } from './StudioStatsSection.js';
import { StudioTransferPanel } from './StudioTransferPanel.js';
import { StudioWorkspaceCheckoutPanel } from './StudioWorkspaceCheckoutPanel.js';
import { detailsPaneForManageTab, type StudioManageTab } from './studioManageTabs.js';
import './studio-manage.css';

export type { StudioManageTab };

export function StudioManagePanel({
  game,
  mediaToken,
  health,
  days,
  healthDays,
  truncated,
  scorecard,
  activeTab,
  onTabChange,
  onClose,
  onDaysChange,
  onOpenPlaytest,
  onOpenBuild,
  onSelectPreviewVersion,
  activePreviewVersion,
  playingVersion,
  onReverted,
  onSwitchToPlatform,
  onNavigate,
  onDraftSharedChange,
  onUnpublished,
  onRemoved,
  onLeftGame,
  standalone = false,
}: {
  game: StudioShelfGame;
  mediaToken?: string;
  health: GameHealth | null;
  days: number;
  healthDays: string[] | null;
  truncated: boolean;
  scorecard: StudioScorecard | null;
  activeTab: StudioManageTab;
  onTabChange: (tab: StudioManageTab) => void;
  onClose?: () => void;
  onDaysChange: (days: number) => void;
  onOpenPlaytest: () => void;
  onOpenBuild?: () => void;
  onSelectPreviewVersion?: (version: string | null) => void;
  activePreviewVersion?: string | null;
  playingVersion?: string | null;
  onReverted?: (result: { version: string; token?: string; roundOpened?: number }) => void;
  onSwitchToPlatform: () => Promise<void>;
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
  const hasHandoffRound = Boolean(mediaToken && mediaToken !== game.token);
  const showConnect = game.lastKnownStatus !== 'abandoned' && (game.lastKnownStatus !== 'published' || hasHandoffRound);
  const showBuild = game.lastKnownStatus !== 'abandoned';
  const hasSlug = Boolean(game.slug && showBuild);
  const canRemove = isOwner && showBuild && (!publishedJob || catalogLive);
  const showSettings = isOwner && (canRemove || Boolean(game.slug && catalogLive) || hasSlug);
  const showStats = Boolean(catalogLive && game.slug);

  const tabs: { id: StudioManageTab; label: string }[] = [
    { id: 'overview', label: t('studioManage.tabOverview') },
    ...(showStats ? [{ id: 'stats' as const, label: t('studioManage.tabStats') }] : []),
    { id: 'versions', label: t('studioManage.tabVersions') },
    ...(hasSlug ? [{ id: 'landing' as const, label: t('studioManage.tabLanding') }] : []),
    ...(showConnect || hasSlug ? [{ id: 'cli' as const, label: t('studioManage.tabCli') }] : []),
    ...(hasSlug
      ? [{ id: 'team' as const, label: t(isOwner ? 'studioManage.tabTeam' : 'studioManage.tabMembers') }]
      : []),
    ...(showSettings ? [{ id: 'settings' as const, label: t('studioManage.tabSettings') }] : []),
  ];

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
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = tabs[nextIndex]!;
    onTabChange(target.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-testid="studio-manage-tab-${target.id}"]`)?.focus();
  };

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
              data-testid={`studio-manage-tab-${entry.id}`}
              onClick={() => onTabChange(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {onClose ? (
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label={t('studioPanel.close')}>
            <PixelIcon name="close" size={14} />
          </button>
        ) : null}
      </div>

      <div className="studio-manage-body" role="tabpanel" data-testid={`studio-manage-pane-${resolvedTab}`}>
        {resolvedTab === 'overview' ? (
          <StudioManageOverview
            game={game}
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
              <h4 className="studio-manage-card-title">{t('studioPanel.rail.media')}</h4>
              <StudioDetailsMedia token={shotToken} emptyLabel={t('studioPanel.rail.mediaEmpty')} />
            </section>
          </div>
        ) : null}

        {resolvedTab === 'landing' && game.slug ? (
          <section className="studio-manage-card">
            <StudioLandingPanel slug={game.slug} live={catalogLive} onNavigate={onNavigate} onOpenBuild={onOpenBuild} />
          </section>
        ) : null}

        {resolvedTab === 'cli' ? (
          <div className="studio-manage-stack">
            {game.slug && showBuild ? (
              <section className="studio-manage-card">
                <StudioWorkspaceCheckoutPanel slug={game.slug} />
              </section>
            ) : null}

            {showConnect ? (
              <section className="studio-manage-card">
                <h4 className="studio-manage-card-title">{t('studioManage.cliGameTitle')}</h4>
                <StudioConnectGuide
                  token={shotToken}
                  key={shotToken}
                  pending={false}
                  unavailableLabel={t('studioPanel.rail.connectEmpty')}
                  panel
                  onSwitchToPlatform={onSwitchToPlatform}
                />
              </section>
            ) : (
              <section className="studio-manage-card studio-manage-keys-link" data-testid="studio-manage-start-round">
                <div className="studio-manage-keys-link-copy">
                  <h4 className="studio-manage-card-title">{t('studioManage.cliGameTitle')}</h4>
                  <p className="studio-manage-muted">{t('studioManage.connectPublishedHint')}</p>
                </div>
                {onOpenBuild ? (
                  <button type="button" className="secondary-btn" onClick={onOpenBuild}>
                    <PixelIcon name="wrench" size={12} /> {t('studioManage.openBuildToConnect')}
                  </button>
                ) : null}
              </section>
            )}

            <section className="studio-manage-card studio-manage-keys-link" data-testid="studio-manage-keys-link">
              <div className="studio-manage-keys-link-copy">
                <h4 className="studio-manage-card-title">{t('studioManage.accountKeysTitle')}</h4>
                <p className="studio-manage-muted">{t('studioManage.accountKeysDesc')}</p>
              </div>
              <button type="button" className="secondary-btn" onClick={() => openAccountSettings('keys')}>
                <PixelIcon name="lock" size={12} /> {t('studioManage.openAccountKeys')}
              </button>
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
            canShare={isOwner && hasSlug}
            onDraftSharedChange={onDraftSharedChange}
            onUnpublished={onUnpublished}
            onRemoved={onRemoved}
          />
        ) : null}
      </div>
    </div>
  );
}
