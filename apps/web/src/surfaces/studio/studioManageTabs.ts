import type { StudioDetailsPane, StudioManageTab } from '@gamedevpl/contract';
import type { StudioTab } from '../../core/router.js';
import { isStudioGamePublished, isStudioGameShelfLive, type StudioShelfGame } from '../../studioShelf.js';

export type { StudioManageTab };

export function detailsPaneForManageTab(tab: StudioManageTab): StudioDetailsPane {
  switch (tab) {
    case 'stats':
      return 'stats';
    case 'versions':
      return 'build';
    case 'landing':
      return 'landing';
    case 'cli':
      return 'connect';
    case 'team':
      return 'members';
    case 'settings':
      return 'settings';
    case 'overview':
    default:
      return 'overview';
  }
}

export type ManageTabItem = { id: StudioManageTab; labelKey: string };

// One list for the tab bar, the command palette and game switching.
export function manageTabItems(game: StudioShelfGame): ManageTabItem[] {
  const catalogLive = isStudioGameShelfLive(game);
  const isOwner = game.viewerRole !== 'editor';
  const abandoned = game.lastKnownStatus === 'abandoned';
  const hasSlug = Boolean(game.slug && !abandoned);
  const canRemove = isOwner && !abandoned && (!isStudioGamePublished(game) || catalogLive);
  const showSettings = isOwner && (canRemove || Boolean(game.slug && catalogLive) || hasSlug);
  return [
    { id: 'overview', labelKey: 'studioManage.tabOverview' },
    ...(catalogLive && game.slug ? [{ id: 'stats' as const, labelKey: 'studioManage.tabStats' }] : []),
    { id: 'versions', labelKey: 'studioManage.tabVersions' },
    ...(hasSlug ? [{ id: 'landing' as const, labelKey: 'studioManage.tabLanding' }] : []),
    ...(hasSlug
      ? [{ id: 'team' as const, labelKey: isOwner ? 'studioManage.tabTeam' : 'studioManage.tabMembers' }]
      : []),
    ...(showSettings ? [{ id: 'settings' as const, labelKey: 'studioManage.tabSettings' }] : []),
  ];
}

// Address `details/cli` means Build with this panel open.
export function isAgentPanelOpen(tab: StudioTab, manageTab: StudioManageTab | undefined): boolean {
  return tab === 'details' && manageTab === 'cli';
}

// The old `cli` tab lives in Build; its address still opens it.
export function canOpenAgentPanel(game: StudioShelfGame): boolean {
  return game.lastKnownStatus !== 'abandoned' && (Boolean(game.slug) || game.lastKnownStatus !== 'published');
}

export function resolveManageTab(game: StudioShelfGame, requested: StudioManageTab): StudioManageTab {
  return manageTabItems(game).some((item) => item.id === requested) ? requested : 'overview';
}
