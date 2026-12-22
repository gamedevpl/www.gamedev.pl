// Baseline Studio details panes; never carries a game slug.
export const STUDIO_DETAILS_PANES = [
  'overview',
  'stats',
  'connect',
  'build',
  'media',
  'landing',
  'workspace',
  'keys',
  'members',
  'transfer',
] as const;
export type StudioDetailsPane = (typeof STUDIO_DETAILS_PANES)[number];

// Surface where a creator clicked submit-for-review; never carries a slug.
export const STUDIO_PUBLISH_CTA_VIAS = ['history', 'editor', 'code'] as const;
export type StudioPublishCtaVia = (typeof STUDIO_PUBLISH_CTA_VIAS)[number];

// Current settings modals measured before the unified settings popup lands.
export const SETTINGS_MODAL_KINDS = ['account_settings', 'edit_profile'] as const;
export type SettingsModalKind = (typeof SETTINGS_MODAL_KINDS)[number];
