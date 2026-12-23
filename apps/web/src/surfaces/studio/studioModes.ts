import type { StudioMode } from '@gamedevpl/contract';
import type { StudioTab } from '../../core/router.js';

export type StudioModeItem = {
  mode: StudioMode;
  labelKey: string;
  shortcut: string;
  available: boolean;
};

export type StudioModeAccess = { hasSlug: boolean; canCode: boolean };

export function modeForStudioTab(tab: StudioTab): StudioMode {
  if (tab === 'details') return 'manage';
  if (tab === 'edit' || tab === 'code') return tab;
  return 'build';
}

export function tabForStudioMode(mode: StudioMode): StudioTab {
  if (mode === 'manage') return 'details';
  if (mode === 'edit' || mode === 'code') return mode;
  return 'thread';
}

// Modes whose panel holds unsaved work and its own draft.
export function isEditorMode(mode: StudioMode): boolean {
  return mode === 'edit' || mode === 'code';
}

// One order for header, phone bar, shortcuts and palette.
export function studioModeItems({ hasSlug, canCode }: StudioModeAccess): StudioModeItem[] {
  return [
    { mode: 'build', labelKey: 'studioShell.modeBuild', shortcut: '1', available: true },
    { mode: 'edit', labelKey: 'studioShell.modeEdit', shortcut: '2', available: hasSlug },
    { mode: 'code', labelKey: 'studioShell.modeCode', shortcut: '3', available: canCode },
    { mode: 'manage', labelKey: 'studioShell.modeManage', shortcut: '4', available: true },
  ];
}

export function workspaceClassName(mode: StudioMode, stageMaximized: boolean, resizing: boolean): string {
  const layout = isEditorMode(mode) ? 'edit' : mode;
  return [
    'studio-workspace-grid',
    `studio-${layout}-layout`,
    stageMaximized ? 'is-stage-maximized' : '',
    resizing ? 'is-resizing' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
