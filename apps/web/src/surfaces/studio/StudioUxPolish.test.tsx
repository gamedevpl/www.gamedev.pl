// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement, useEffect, useState, type MutableRefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { User } from '../../AuthContext.js';
import { canonicalPath, parsePathRoute, studioPath } from '../../core/router.js';
import { needsStudioAttention, studioShelfStatusKind, type StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { computeEditorChangeSummary, editorHasBoard } from './editorChangeSummary.js';
import { StudioBuildBanner } from './StudioBuildBanner.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { StudioShelfControls, StudioShelfList } from './StudioShelf.js';
import { StudioStageStatusbar } from './StudioStageStatusbar.js';
import { clampRightWidthForContainer } from './useStudioPanelSplit.js';
import type { StudioEditHandle } from './studioEditHandle.js';
import type { StudioShellProps } from './studioShellTypes.js';

const mockUser = vi.hoisted(() => ({
  current: {
    uid: 'g:12345',
    email: 'grzegorz@gmail.com',
    name: 'Grzegorz',
    handle: 'gtanczyk',
    tier: 'trusted',
    admin: true,
  } as User,
}));

const mockEditState = vi.hoisted(() => ({
  hasBoard: false,
  canPublish: true,
  changes: ['Gravity: 9.8 → 12'],
  flushResult: 'ok' as 'ok' | 'error' | 'conflict',
}));

vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({ user: mockUser.current, logout: vi.fn(), deleteAccount: vi.fn(), refreshUser: vi.fn() }),
}));
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn() }));
vi.mock('./EditorPanel.js', () => ({
  EditorPanel: ({
    editHandleRef,
    onCanPublishChange,
    onHasBoardChange,
  }: {
    editHandleRef?: MutableRefObject<StudioEditHandle | null>;
    onCanPublishChange?: (can: boolean) => void;
    onHasBoardChange?: (has: boolean) => void;
  }) => {
    useEffect(() => {
      onHasBoardChange?.(mockEditState.hasBoard);
      onCanPublishChange?.(mockEditState.canPublish);
      if (editHandleRef) {
        editHandleRef.current = {
          flushBeforeLeave: async () => mockEditState.flushResult,
          publish: async () => ({ ok: true }),
          canPublish: () => mockEditState.canPublish,
          describeChanges: () => ({ versionTag: '#3fa9c1', items: mockEditState.changes }),
        };
      }
      return () => {
        if (editHandleRef) editHandleRef.current = null;
      };
    }, [editHandleRef, onCanPublishChange, onHasBoardChange]);
    return createElement('div', { 'data-testid': 'mock-editor' }, 'Editor');
  },
}));
vi.mock('./CodeSurface.js', () => ({
  CodeSurface: () => createElement('div', { 'data-testid': 'mock-code' }, 'Code'),
}));

const { StudioShell } = await import('./StudioShell.js');

function gameFixture(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Neon Grand Prix',
    slug: 'neon-grand-prix',
    lastKnownStatus: 'published',
    editable: true,
    codeSurface: true,
    publishedVersion: '20261220-3fa9c1',
    createdAt: new Date().toISOString(),
    publishedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeShellProps(overrides: Partial<StudioShellProps> = {}): StudioShellProps {
  const game = overrides.game ?? gameFixture();
  return {
    game,
    shelfGames: [game],
    studioStatus: { status: 'published', slug: game.slug } as SubmissionStatus,
    userHandle: 'gtanczyk',
    tab: 'thread',
    openTab: vi.fn(),
    onSelectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    isCompact: false,
    stageHasHtml: true,
    stageRawHtml: '<html></html>',
    stageNode: createElement('div'),
    threadNode: createElement('div', null, 'Thread'),
    renderShelfSidebar: (_select, _create, railAction) => createElement('div', null, 'Shelf', railAction),
    inviteInboxesNode: null,
    hasPendingInboxes: false,
    shareSlot: null,
    health: null,
    days: 7,
    healthDays: null,
    truncated: false,
    scorecard: null,
    onDaysChange: vi.fn(),
    onOpenPlaytest: vi.fn(),
    onSelectPreviewVersion: vi.fn(),
    activePreviewVersion: null,
    playingVersion: null,
    onReverted: vi.fn(),
    onSwitchToPlatform: vi.fn(async () => {}),
    onDraftSharedChange: vi.fn(),
    onUnpublished: vi.fn(),
    onRemoved: vi.fn(),
    onLeftGame: vi.fn(),
    editorPushRef: { current: null },
    editorController: null,
    pendingCodeActions: null,
    onPendingCodeActionsConsumed: vi.fn(),
    onPreviewReady: vi.fn(),
    onActionsMenuCancelled: vi.fn(),
    onPrefillChat: vi.fn(),
    mediaToken: game.token,
    ...overrides,
  };
}

describe('Studio UX polish', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    localStorage.clear();
    mockEditState.hasBoard = false;
    mockEditState.canPublish = true;
    mockEditState.changes = ['Gravity: 9.8 → 12'];
    mockEditState.flushResult = 'ok';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
  });

  it('item 1: keeps the exact same stage DOM node mounted across Build -> Edit -> Manage -> Build', async () => {
    let mountCount = 0;
    function StageProbe() {
      useEffect(() => {
        mountCount += 1;
      }, []);
      return createElement('div', { 'data-testid': 'stage-probe' }, 'Game running');
    }

    const g1 = gameFixture();
    const g2 = gameFixture({ token: 'tok-2', title: '2D Total War', slug: 'total-war' });
    function ShellHarness() {
      const [tab, setTab] = useState<'thread' | 'edit' | 'code' | 'details'>('thread');
      return createElement(
        StudioShell,
        makeShellProps({
          game: g1,
          shelfGames: [g1, g2],
          tab,
          openTab: (next) => setTab(next),
          stageNode: createElement(StageProbe),
        }),
      );
    }

    await act(async () => root.render(createElement(ShellHarness)));
    const probeBefore = host.querySelector('[data-testid="stage-probe"]');
    expect(mountCount).toBe(1);

    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-mode-edit"]')?.click());
    expect(host.querySelector('[data-testid="stage-probe"]')).toBe(probeBefore);
    expect(mountCount).toBe(1);

    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-mode-manage"]')?.click());
    expect(host.querySelector('[data-testid="stage-probe"]')).toBe(probeBefore);
    expect(host.querySelector<HTMLElement>('.studio-stage-pane')?.hidden).toBe(true);
    expect(mountCount).toBe(1);

    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-mode-build"]')?.click());
    expect(host.querySelector('[data-testid="stage-probe"]')).toBe(probeBefore);
    expect(host.querySelector<HTMLElement>('.studio-stage-pane')?.hidden).toBe(false);
    expect(mountCount).toBe(1);
  });

  it('items 2 & 19: renders Play & note and Maximize buttons in stage statusbar', async () => {
    const onPlayAndNote = vi.fn();
    const onToggleMaximized = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioStageStatusbar, {
          shownOrigin: { kind: 'delivered', version: '20261220-3fa9c1', at: null, versionLabel: null },
          stageStatus: { kind: 'ready' },
          posture: 'watch',
          shownHtml: '<html></html>',
          paused: false,
          onPause: vi.fn(),
          onResume: vi.fn(),
          onRequestWatch: vi.fn(),
          onPlayAndNote,
          isMaximized: false,
          onToggleMaximized,
        }),
      );
    });
    const playNoteBtn = host.querySelector<HTMLButtonElement>('[data-testid="studio-stage-play-note-btn"]');
    expect(playNoteBtn?.textContent).toContain('Play & note');
    await act(async () => playNoteBtn?.click());
    expect(onPlayAndNote).toHaveBeenCalledTimes(1);

    const maxBtn = host.querySelector<HTMLButtonElement>('[data-testid="studio-stage-maximize-btn"]');
    await act(async () => maxBtn?.click());
    expect(onToggleMaximized).toHaveBeenCalledTimes(1);
  });

  it('items 4 & 5: hides Board when absent, computes param diffs, and lists title/tag/changes in submit confirm', async () => {
    expect(editorHasBoard({ version: 1, params: {}, content: {} }, false)).toBe(false);
    expect(
      editorHasBoard({ version: 1, params: {}, content: {}, layers: { map: { kind: 'tilemap' } as never } }, false),
    ).toBe(true);

    const summary = computeEditorChangeSummary(
      {
        version: '20261220-3fa9c1',
        definition: {
          version: 1,
          params: {
            gravity: { type: 'number', min: 1, max: 20, default: 9.8, label: { en: 'Gravity', pl: 'Grawitacja' } },
          },
          content: {},
        },
        content: { params: { gravity: 9.8 } },
        draft: null,
      },
      { params: { gravity: 12 } },
      (label) => label.en,
    );
    expect(summary.hasChanges).toBe(true);
    expect(summary.items).toEqual(['Gravity: 9.8 → 12']);

    await act(async () => root.render(createElement(StudioShell, makeShellProps({ tab: 'edit' }))));
    expect(host.querySelector('[data-testid="studio-subtab-board"]')).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')?.click());
    const dialog = document.body.querySelector('.studio-submit-confirm-card');
    expect(dialog?.textContent).toContain('Neon Grand Prix');
    expect(dialog?.textContent).toContain('#3fa9c1');
    expect(dialog?.textContent).toContain('Gravity: 9.8 → 12');
  });

  it('item 7: persists Manage sub-tabs in URL paths and round-trips cleanly', () => {
    expect(studioPath('neon-grand-prix', 'details', 'stats')).toBe('/studio/neon-grand-prix/details/stats');
    expect(studioPath('neon-grand-prix', 'details', 'overview')).toBe('/studio/neon-grand-prix/details');
    expect(parsePathRoute('/studio/neon-grand-prix/details/versions')).toEqual({
      view: 'studio',
      game: 'neon-grand-prix',
      tab: 'details',
      manageTab: 'versions',
    });
    expect(canonicalPath('/studio/neon-grand-prix/details/overview')).toBe('/studio/neon-grand-prix/details');
    expect(canonicalPath('/studio/neon-grand-prix/details/stats')).toBeNull();
  });

  it('items 8 & 18: excludes 12-day stale drafts from Needs attention, renders thumbnails/status, and opens first match on Enter', async () => {
    const now = Date.now();
    const stale = gameFixture({
      token: 'stale-1',
      title: 'Old Draft',
      slug: 'old-draft',
      lastKnownStatus: 'building',
      publishedAt: undefined,
      createdAt: new Date(now - 12 * 86400_000).toISOString(),
    });
    const fresh = gameFixture({
      token: 'fresh-1',
      title: 'Active Race',
      slug: 'active-race',
      lastKnownStatus: 'building',
      publishedAt: undefined,
      createdAt: new Date(now - 3600_000).toISOString(),
    });
    expect(needsStudioAttention(stale, now)).toBe(false);
    expect(studioShelfStatusKind(stale, now)).toBe('waiting_on_you');
    expect(needsStudioAttention(fresh, now)).toBe(true);
    expect(studioShelfStatusKind(fresh, now)).toBe('building');

    const onSelectFirst = vi.fn();
    await act(async () => {
      root.render(
        createElement('div', null, [
          createElement(StudioShelfControls, {
            key: 'c',
            searchInputId: 'q',
            query: 'old',
            filter: 'all',
            showTools: true,
            attentionCount: 1,
            liveCount: 0,
            totalCount: 2,
            partial: false,
            onQueryChange: vi.fn(),
            onFilterChange: vi.fn(),
            onSelectFirst,
          }),
          createElement(StudioShelfList, {
            key: 'l',
            games: [fresh, stale],
            allGames: [fresh, stale],
            selected: fresh.token,
            locale: 'en',
            emptyLabel: 'Empty',
            posterBySlug: new Map([['active-race', '/api/games/active-race/media/shot.png?w=160']]),
            onSelect: vi.fn(),
          }),
        ]),
      );
    });
    expect(host.querySelector('.studio-shelf-thumb img')?.getAttribute('src')).toBe(
      '/api/games/active-race/media/shot.png?w=160',
    );
    expect(host.textContent).toContain('Waiting on you');
    expect(host.textContent).toContain('Building…');

    const search = host.querySelector<HTMLInputElement>('#q')!;
    await act(async () => {
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onSelectFirst).toHaveBeenCalledTimes(1);
  });

  it('items 18 & 19: opens Cmd+K palette, switches modes with 1/2/3, and collapses desktop rail', async () => {
    const openTab = vi.fn();
    const g1 = gameFixture();
    const g2 = gameFixture({ token: 'tok-2', title: '2D Total War', slug: 'total-war' });
    await act(async () => {
      root.render(createElement(StudioShell, makeShellProps({ game: g1, shelfGames: [g1, g2], openTab })));
    });

    expect(host.querySelector('[data-testid="studio-project-rail"]')).not.toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-rail-toggle"]')?.click());
    expect(host.querySelector('[data-testid="studio-project-rail"]')).toBeNull();
    expect(host.querySelector('[data-testid="studio-rail-strip"]')).not.toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-panel-collapse"]')?.click());
    expect(host.querySelector<HTMLElement>('.studio-side-panel')?.hidden).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-panel-expand"]')?.click());
    expect(host.querySelector<HTMLElement>('.studio-side-panel')?.hidden).toBe(false);

    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true })));
    expect(openTab).toHaveBeenCalledWith('edit');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    });
    expect(document.body.querySelector('[data-testid="studio-command-palette"]')).not.toBeNull();
  });

  it('item 20: shows active agent step and clickable latest screenshot preview in StudioBuildBanner', async () => {
    const onOpenMedia = vi.fn();
    const g = gameFixture({ lastKnownStatus: 'building', publishedAt: undefined });
    const status: SubmissionStatus = {
      status: 'building',
      slug: g.slug,
      builder: 'platform',
      progress: {
        headSha: 'abc123',
        commits: [],
        revisions: [],
        checklist: [{ text: 'Tune steering', checked: false }],
      },
      events: [{ id: 'ev-1', kind: 'step', createdAt: 'now', step: 'mechanics', text: 'Adding neon drift sparks' }],
      media: [{ source: 'channel', ref: 'shot-1', label: 'Track preview', createdAt: 'now' }],
    };
    const snapshot = deriveStudioPublishSnapshot({
      game: g,
      status,
      userHandle: 'gtanczyk',
      mode: 'build',
      editSubTab: 'params',
      stageHasHtml: true,
    });
    await act(async () => {
      root.render(
        createElement(StudioBuildBanner, {
          game: g,
          status,
          token: g.token,
          snapshot,
          onSwitchToPlatform: vi.fn(async () => {}),
          onSendErrorsToOwnAgent: vi.fn(),
          onFixWithAssistant: vi.fn(),
          onOpenManageRemoval: vi.fn(),
          onOpenMedia,
          onAbandoned: vi.fn(),
          onRetried: vi.fn(),
        }),
      );
    });
    expect(host.querySelector('[data-testid="studio-agent-active-step"]')?.textContent).toContain(
      'Adding neon drift sparks',
    );
    const shotBtn = host.querySelector<HTMLButtonElement>('[data-testid="studio-agent-latest-shot"]');
    expect(shotBtn?.textContent).toContain('Track preview');
    await act(async () => shotBtn?.click());
    expect(onOpenMedia).toHaveBeenCalledTimes(1);
  });

  it('guards command palette Manage tab navigation when leaving Edit fails to save', async () => {
    mockEditState.flushResult = 'error';
    const openTab = vi.fn();
    await act(async () => root.render(createElement(StudioShell, makeShellProps({ tab: 'edit', openTab }))));
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    });
    const statsItem = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.studio-cmd-item')).find((b) =>
      b.textContent?.includes('Stats'),
    );
    expect(statsItem).toBeDefined();
    await act(async () => statsItem!.click());
    expect(openTab).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="studio-save-guard-error"]')).not.toBeNull();
  });

  it('keeps maximized stage single-cell across Edit subtabs and compact mobile CSS', () => {
    const shellCss = readFileSync(join(import.meta.dirname, './studio-shell.css'), 'utf8');
    const mobileCss = readFileSync(join(import.meta.dirname, './studio-mobile.css'), 'utf8');
    expect(shellCss).toMatch(
      /\.studio-workspace-grid\.is-stage-maximized\s*\{[\s\S]*grid-template-rows:\s*minmax\(0,\s*1fr\)/,
    );
    expect(shellCss).toContain(
      ".studio-workspace-grid.studio-edit-layout[data-edit-subtab='params']:not(.is-stage-maximized)",
    );
    expect(mobileCss).toContain('.studio-workspace-grid.studio-build-layout:not(.is-stage-maximized)');
    expect(mobileCss).toContain(
      ".studio-workspace-grid.studio-edit-layout[data-edit-subtab='params']:not(.is-stage-maximized)",
    );
  });

  it('re-clamps persisted wide panel widths when the workspace shrinks', async () => {
    expect(clampRightWidthForContainer(900, 'build', 700)).toBe(372);
    expect(clampRightWidthForContainer(900, 'code', 700)).toBe(354);
    expect(clampRightWidthForContainer(900, 'build', 500)).toBe(174);

    localStorage.setItem('gdpl:studio-split:build', '920');
    let rectWidth = 760;
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('studio-workspace-grid')) {
        return {
          width: rectWidth,
          height: 600,
          top: 0,
          left: 0,
          right: rectWidth,
          bottom: 600,
          x: 0,
          y: 0,
          toJSON() {},
        };
      }
      return origRect.call(this);
    };
    try {
      await act(async () => root.render(createElement(StudioShell, makeShellProps({ tab: 'thread' }))));
      const grid = host.querySelector<HTMLElement>('.studio-workspace-grid')!;
      expect(grid.style.getPropertyValue('--studio-right-width')).toBe('434px');

      rectWidth = 640;
      await act(async () => window.dispatchEvent(new Event('resize')));
      expect(grid.style.getPropertyValue('--studio-right-width')).toBe('314px');
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });
});
