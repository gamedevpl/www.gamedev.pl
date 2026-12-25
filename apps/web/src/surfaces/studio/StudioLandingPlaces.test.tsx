// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { notePendingReviews, noteReviewChanged } from '../../pendingReviews.js';
import type { Proposal } from '../../proposalsApi.js';
import {
  filterStudioGames,
  needsStudioAttention,
  studioShelfStatusKind,
  type StudioShelfGame,
} from '../../studioShelf.js';
import { stageFrameScale } from './stageFrameScale.js';
import { StudioCommandPalette } from './StudioCommandPalette.js';
import { StudioRail } from './StudioRail.js';
import { manageTabItems, resolveManageTab } from './studioManageTabs.js';
import { studioModeItems } from './studioModes.js';
import { resolveTab, studioModeAccess } from './studioTabs.js';

vi.mock('../../AuthContext.js', () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }));
vi.mock('../../NotificationBell.js', () => ({ NotificationBell: () => null }));

const LIVE: StudioShelfGame = {
  token: 'tok-live',
  title: 'Live Game',
  slug: 'live-game',
  createdAt: '2026-07-01T00:00:00.000Z',
  lastKnownStatus: 'published',
  publishedAt: '2026-07-01T00:00:00.000Z',
};
const DRAFT: StudioShelfGame = {
  token: 'tok-draft',
  title: 'Fresh Idea',
  createdAt: '2026-07-01T00:00:00.000Z',
  lastKnownStatus: 'building',
};

function proposal(id: string, state: Proposal['state']): Proposal {
  return {
    id,
    targetSlug: 'live-game',
    proposerUid: 'g:player',
    state,
    title: 'Add a boss',
    description: 'A boss at the end.',
    base: { kind: 'store', version: 'v1' },
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    thread: [],
    platformOwned: false,
  };
}

describe('landing in the right place', () => {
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
    notePendingReviews([]);
  });

  it('counts a row as needing attention exactly when its label says so', () => {
    const now = Date.parse('2026-07-02T00:00:00.000Z');
    const at = (status: StudioShelfGame['lastKnownStatus'], hoursAgo = 1): StudioShelfGame => ({
      ...DRAFT,
      lastKnownStatus: status,
      createdAt: new Date(now - hoursAgo * 3600_000).toISOString(),
    });
    const rows = [at('needs_changes'), at('in_review'), at('building', 100), at('building'), at('publishing'), LIVE];
    expect(rows.map((row) => [studioShelfStatusKind(row, now), needsStudioAttention(row, now)])).toEqual([
      ['needs_fixes', true],
      ['ready_to_submit', true],
      ['waiting_on_you', true],
      ['building', false],
      ['publishing', false],
      ['live', false],
    ]);
  });

  it('puts a live game with a waiting player proposal on the attention list', async () => {
    const pendingReviews = new Map([['live-game', 1]]);
    expect(filterStudioGames([LIVE], { filter: 'attention', pendingReviews })).toEqual([LIVE]);
    expect(filterStudioGames([LIVE], { filter: 'attention' })).toEqual([]);

    const label = () => host.querySelector('[data-testid="studio-rail-game"]')?.getAttribute('aria-label');
    await act(async () => {
      notePendingReviews([proposal('p1', 'in_review'), proposal('p2', 'in_review'), proposal('p3', 'declined')]);
      root.render(
        createElement(StudioRail, {
          games: [LIVE],
          activeToken: null,
          place: 'home',
          coverOf: () => undefined,
          onSelectGame: vi.fn(),
          onNavigate: vi.fn(),
        }),
      );
    });
    expect(label()).toContain('waiting for you');
    await act(async () => noteReviewChanged(proposal('p1', 'accepted')));
    expect(label()).toContain('waiting for you');
    await act(async () => noteReviewChanged(proposal('p2', 'declined')));
    expect(label()).toBe('Live Game');
  });

  it('keeps the Manage tab across games, falling back when the game lacks it', () => {
    expect(resolveManageTab(LIVE, 'versions')).toBe('versions');
    expect(resolveManageTab(LIVE, 'stats')).toBe('overview');
    expect(resolveManageTab({ ...LIVE, viewerRole: 'editor' }, 'settings')).toBe('overview');
  });

  it('has Stats only for a public game, so a draft falls back to the chat', () => {
    expect(resolveTab(LIVE, 'stats')).toBe('stats');
    expect(resolveTab(DRAFT, 'stats')).toBe('thread');
    expect(resolveTab({ ...LIVE, live: false }, 'stats')).toBe('thread');
    const modes = (game: StudioShelfGame) => studioModeItems(studioModeAccess(game)).map((item) => item.mode);
    expect(modes(LIVE)).toContain('stats');
    expect(modes(DRAFT)).not.toContain('stats');
  });

  it('offers every Manage tab of the open game in the command palette', async () => {
    const onOpenManageTab = vi.fn();
    const render = (game: StudioShelfGame) =>
      act(async () =>
        root.render(
          createElement(StudioCommandPalette, {
            isOpen: true,
            onClose: vi.fn(),
            games: [game],
            activeGameToken: game.token,
            coverOf: () => undefined,
            game: {
              hasSlug: Boolean(game.slug),
              canCode: true,
              hasStats: true,
              canPlayPublic: false,
              isStageMaximized: false,
              onModeChange: vi.fn(),
              onOpenManageTab,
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
    const options = () =>
      Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).filter((option) =>
        option.textContent?.startsWith('Manage:'),
      );

    await render(LIVE);
    expect(options()).toHaveLength(manageTabItems(LIVE).length);
    await act(async () => options()[0]!.click());
    expect(onOpenManageTab).toHaveBeenCalledWith('overview');

    // Focus stays in the box; the box names the chosen row.
    const box = document.body.querySelector<HTMLInputElement>('[role="combobox"]')!;
    const chosen = () => document.getElementById(box.getAttribute('aria-activedescendant')!);
    const first = chosen();
    expect(first?.ariaSelected).toBe('true');
    await act(async () => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(chosen()).not.toBe(first);
    expect(chosen()?.ariaSelected).toBe('true');

    await render(DRAFT);
    expect(options().some((option) => option.textContent?.includes('Statistics'))).toBe(false);
  });

  it('shows a narrow desktop preview at a width games do not take for a phone', () => {
    expect(340 / stageFrameScale(340, 700, false)).toBeCloseTo(501);
    expect(stageFrameScale(340, 700, true)).toBe(1);
    expect(stageFrameScale(700, 400, false)).toBe(1);
    expect(stageFrameScale(340, 200, false)).toBe(1);
  });
});
