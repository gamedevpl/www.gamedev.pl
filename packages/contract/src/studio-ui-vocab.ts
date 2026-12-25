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
  'settings',
] as const;
export type StudioDetailsPane = (typeof STUDIO_DETAILS_PANES)[number];

// Surface where a creator clicked submit-for-review; never carries a slug.
export const STUDIO_PUBLISH_CTA_VIAS = ['history', 'editor', 'code', 'bar'] as const;
export type StudioPublishCtaVia = (typeof STUDIO_PUBLISH_CTA_VIAS)[number];

// Current settings modals measured before the unified settings popup lands.
export const SETTINGS_MODAL_KINDS = ['account_settings', 'edit_profile'] as const;
export type SettingsModalKind = (typeof SETTINGS_MODAL_KINDS)[number];

// Sections inside the unified Settings modal; never carries a uid.
export const SETTINGS_SECTIONS = ['profile', 'notifications', 'keys', 'account'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

// Top-level modes in Creator Studio; never carries a slug.
export const STUDIO_MODES = ['build', 'edit', 'code', 'manage', 'stats'] as const;
export type StudioMode = (typeof STUDIO_MODES)[number];

// Studio home: shown, then the kind of row followed; never a slug.
export const STUDIO_HOME_STEPS = [
  'opened',
  'resume',
  'asks',
  'needs_fixes',
  'proposals',
  'ready_to_submit',
  'in_progress',
  'idle',
  'recent',
] as const;
export type StudioHomeStep = (typeof STUDIO_HOME_STEPS)[number];

// Manage tabs in the URL; `stats` only redirects to its own mode.
export const STUDIO_MANAGE_TABS = ['overview', 'stats', 'versions', 'landing', 'cli', 'team', 'settings'] as const;
export type StudioManageTab = (typeof STUDIO_MANAGE_TABS)[number];
