// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioMode } from '@gamedevpl/contract';
import i18n from '../../i18n/index.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';
import { StudioMobileTabs } from './StudioMobileTabs.js';
import { isEditorMode, isPageMode, modeForStudioTab, studioModeItems, tabForStudioMode } from './studioModes.js';
import { splitBucketFor } from './useStudioPanelSplit.js';
import { useStudioShortcuts } from './useStudioShortcuts.js';

const MODES: StudioMode[] = ['build', 'edit', 'code', 'manage', 'stats'];

describe('Code as its own studio mode', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('maps every mode to a tab and back, with Code apart from Edit', () => {
    for (const mode of MODES) expect(modeForStudioTab(tabForStudioMode(mode))).toBe(mode);
    expect(MODES.filter(isEditorMode)).toEqual(['edit', 'code']);
    expect(MODES.filter(isPageMode)).toEqual(['manage', 'stats']);
    expect(splitBucketFor('code', 'params')).toBe('code');
    expect(splitBucketFor('edit', 'board')).toBe('board');
  });

  it('keeps shortcut numbers stable when Code is unavailable', async () => {
    const onModeChange = vi.fn();
    const Harness = ({ canCode, hasStats }: { canCode: boolean; hasStats: boolean }) => {
      useStudioShortcuts({
        hasSlug: true,
        canCode,
        hasStats,
        disabled: false,
        stageMaximized: false,
        onToggleCommandPalette: vi.fn(),
        onModeChange,
        onRestoreStage: vi.fn(),
      });
      return null;
    };
    const press = (key: string) => act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key })));

    await act(async () => root.render(createElement(Harness, { canCode: true, hasStats: true })));
    for (const key of ['1', '2', '3', '4', '5']) await press(key);
    expect(onModeChange.mock.calls.map(([mode]) => mode)).toEqual(MODES);

    onModeChange.mockClear();
    await act(async () => root.render(createElement(Harness, { canCode: false, hasStats: false })));
    for (const key of ['3', '4', '5']) await press(key);
    expect(onModeChange.mock.calls.map(([mode]) => mode)).toEqual(['manage']);
  });

  it('puts Code on the phone bar and disables it without a code surface', async () => {
    const onModeChange = vi.fn();
    const render = (canCode: boolean) =>
      act(async () =>
        root.render(
          createElement(StudioMobileTabs, { mode: 'build', hasSlug: true, canCode, hasStats: false, onModeChange }),
        ),
      );
    const codeTab = () => host.querySelector<HTMLButtonElement>('[data-testid="studio-mobile-tab-code"]')!;

    await render(true);
    expect(Array.from(host.querySelectorAll('[role="tab"]')).map((tab) => tab.textContent)).toEqual([
      'Build',
      'Edit',
      'Code',
      'Manage',
    ]);
    await act(async () => codeTab().click());
    expect(onModeChange).toHaveBeenCalledWith('code');

    await render(false);
    expect(codeTab().disabled).toBe(true);
  });

  it('offers Code in the command palette only when it can open', async () => {
    const onModeChange = vi.fn();
    const labels = () =>
      Array.from(document.body.querySelectorAll('[role="option"]')).map((option) => option.textContent ?? '');
    const render = (canCode: boolean) =>
      act(async () =>
        root.render(
          createElement(StudioCommandPalette, {
            isOpen: true,
            onClose: vi.fn(),
            games: [],
            activeGameToken: 'tok-1',
            coverOf: () => undefined,
            game: {
              hasSlug: true,
              canCode,
              hasStats: false,
              canPlayPublic: false,
              isStageMaximized: false,
              onModeChange,
              onOpenManageTab: vi.fn(),
              onPlayAndNote: vi.fn(),
              onPlayPublic: vi.fn(),
              onToggleMaximizeStage: vi.fn(),
            },
            onSelectGame: vi.fn(),
            onOpenLibrary: vi.fn(),
            onOpenSettings: vi.fn(),
            onNewGame: vi.fn(),
          }),
        ),
      );

    await render(true);
    expect(labels().some((label) => label.startsWith('Code'))).toBe(true);
    await render(false);
    expect(labels().some((label) => label.startsWith('Code'))).toBe(false);
    expect(
      studioModeItems({ hasSlug: true, canCode: false, hasStats: false }).find((item) => item.mode === 'code')
        ?.available,
    ).toBe(false);
  });
});
