import type { StudioManageTab } from '@gamedevpl/contract';

// Where a notification about one game lands.
export function studioGameLink(slug: string | undefined, manageTab?: StudioManageTab): string {
  if (!slug) return '/studio';
  return manageTab ? `/studio/${slug}/details/${manageTab}` : `/studio/${slug}`;
}
