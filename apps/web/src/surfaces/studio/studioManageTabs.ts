import type { StudioDetailsPane } from '@gamedevpl/contract';

export type StudioManageTab = 'overview' | 'versions' | 'landing' | 'cli' | 'team';

export function manageTabForLegacyPane(pane: StudioDetailsPane): StudioManageTab {
  switch (pane) {
    case 'build':
    case 'media':
      return 'versions';
    case 'landing':
      return 'landing';
    case 'connect':
    case 'workspace':
    case 'keys':
      return 'cli';
    case 'members':
    case 'transfer':
      return 'team';
    case 'overview':
    case 'stats':
    default:
      return 'overview';
  }
}

export function legacyPaneForManageTab(tab: StudioManageTab): StudioDetailsPane {
  switch (tab) {
    case 'versions':
      return 'build';
    case 'landing':
      return 'landing';
    case 'cli':
      return 'connect';
    case 'team':
      return 'members';
    case 'overview':
    default:
      return 'overview';
  }
}
