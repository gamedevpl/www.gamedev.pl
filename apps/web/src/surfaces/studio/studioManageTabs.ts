import type { StudioDetailsPane, StudioManageTab } from '@gamedevpl/contract';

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
