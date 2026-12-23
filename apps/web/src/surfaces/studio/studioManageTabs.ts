import type { StudioDetailsPane, StudioManageTab } from '@gamedevpl/contract';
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
export function manageTabItems(game: StudioShelfGame, hasHandoffRound = false): ManageTabItem[] {
  const catalogLive = isStudioGameShelfLive(game);
  const isOwner = game.viewerRole !== 'editor';
  const abandoned = game.lastKnownStatus === 'abandoned';
  const canConnect = !abandoned && (game.lastKnownStatus !== 'published' || hasHandoffRound);
  const hasSlug = Boolean(game.slug && !abandoned);
  const canRemove = isOwner && !abandoned && (!isStudioGamePublished(game) || catalogLive);
  const showSettings = isOwner && (canRemove || Boolean(game.slug && catalogLive) || hasSlug);
  return [
    { id: 'overview', labelKey: 'studioManage.tabOverview' },
    ...(catalogLive && game.slug ? [{ id: 'stats' as const, labelKey: 'studioManage.tabStats' }] : []),
    { id: 'versions', labelKey: 'studioManage.tabVersions' },
    ...(hasSlug ? [{ id: 'landing' as const, labelKey: 'studioManage.tabLanding' }] : []),
    ...(canConnect || hasSlug ? [{ id: 'cli' as const, labelKey: 'studioManage.tabCli' }] : []),
    ...(hasSlug
      ? [{ id: 'team' as const, labelKey: isOwner ? 'studioManage.tabTeam' : 'studioManage.tabMembers' }]
      : []),
    ...(showSettings ? [{ id: 'settings' as const, labelKey: 'studioManage.tabSettings' }] : []),
  ];
}

export function resolveManageTab(game: StudioShelfGame, requested: StudioManageTab): StudioManageTab {
  return manageTabItems(game).some((item) => item.id === requested) ? requested : 'overview';
}
