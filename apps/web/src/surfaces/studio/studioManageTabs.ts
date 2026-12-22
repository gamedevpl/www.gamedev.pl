import type { StudioDetailsPane } from '@gamedevpl/contract';

export type StudioManageTab = 'overview' | 'versions' | 'landing' | 'cli' | 'team';

export function detailsPaneForManageTab(tab: StudioManageTab): StudioDetailsPane {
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
