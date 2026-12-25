import type { StudioMode } from '@gamedevpl/contract';
import type { StudioTab } from '../../core/router.js';

export type StudioModeItem = {
  mode: StudioMode;
  labelKey: string;
  shortcut: string;
  available: boolean;
};

export type StudioModeAccess = { hasSlug: boolean; canCode: boolean; hasStats: boolean };

export function modeForStudioTab(tab: StudioTab): StudioMode {
  if (tab === 'details') return 'manage';
  if (tab === 'edit' || tab === 'code' || tab === 'stats') return tab;
  return 'build';
}

export function tabForStudioMode(mode: StudioMode): StudioTab {
  if (mode === 'manage') return 'details';
  if (mode === 'edit' || mode === 'code' || mode === 'stats') return mode;
  return 'thread';
}

// Modes whose panel holds unsaved work and its own draft.
export function isEditorMode(mode: StudioMode): boolean {
  return mode === 'edit' || mode === 'code';
}

// Modes that fill the page, with no game beside them.
export function isPageMode(mode: StudioMode): boolean {
  return mode === 'manage' || mode === 'stats';
}

// One order for header, phone bar, shortcuts and palette.
export function studioModeItems({ hasSlug, canCode, hasStats }: StudioModeAccess): StudioModeItem[] {
  return [
    { mode: 'build', labelKey: 'studioShell.modeBuild', shortcut: '1', available: true },
    { mode: 'edit', labelKey: 'studioShell.modeEdit', shortcut: '2', available: hasSlug },
    { mode: 'code', labelKey: 'studioShell.modeCode', shortcut: '3', available: canCode },
    { mode: 'manage', labelKey: 'studioShell.modeManage', shortcut: '4', available: true },
    // Without players there is nothing to count, so no tab.
    ...(hasStats
      ? [{ mode: 'stats' as const, labelKey: 'studioShell.modeStats', shortcut: '5', available: true }]
      : []),
  ];
}

export function workspaceClassName(mode: StudioMode, stageMaximized: boolean, resizing: boolean): string {
  const layout = isEditorMode(mode) ? 'edit' : isPageMode(mode) ? 'manage' : mode;
  return [
    'studio-workspace-grid',
    `studio-${layout}-layout`,
    stageMaximized ? 'is-stage-maximized' : '',
    resizing ? 'is-resizing' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
