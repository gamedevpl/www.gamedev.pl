// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';

const apiMocks = vi.hoisted(() => ({
  lastTheaterProps: null as null | { source: unknown; badge?: { label?: string } },
}));

vi.mock('../../GameTheater.js', () => ({
  GameTheater: (props: { source: unknown; badge?: { label?: string } }) => {
    apiMocks.lastTheaterProps = props;
    return createElement('div', { 'data-testid': 'captured-theater' }, JSON.stringify(props.source));
  },
}));
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({
    user: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev' },
    logout: vi.fn(),
    deleteAccount: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn() }));

const { StudioStageCard } = await import('./StudioStageCard.js');
const { StudioV3Shell } = await import('./StudioV3Shell.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function baseGame(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    lastKnownStatus: 'in_review',
    editable: true,
    codeSurface: true,
    publishedAt: '2026-12-20T00:00:00Z',
    publishedVersion: '20261220-3fa9c1',
    createdAt: '2026-12-19T00:00:00Z',
    ...overrides,
  };
}

function shellProps(overrides: Partial<Parameters<typeof StudioV3Shell>[0]> = {}): Parameters<typeof StudioV3Shell>[0] {
  const game = baseGame();
  return {
    game,
    shelfGames: [game],
    studioStatus: { status: 'building', slug: 'biplane-skirmish' } as SubmissionStatus,
    userHandle: 'marek_dev',
    tab: 'thread',
    openTab: vi.fn(),
    onSelectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    isCompact: false,
    stageHasHtml: true,
    stageRawHtml: '<html>NEW_UNPUBLISHED_PREVIEW</html>',
    stageNode: createElement('div'),
    threadNode: createElement('div'),
    renderShelfSidebar: () => null,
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
    mediaToken: 'tok-1',
    ...overrides,
  };
}

describe('Studio shell regressions (items 4, 10, 11, 16)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    apiMocks.lastTheaterProps = null;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
  });

  it('item 4: Play public launches published slug even when newer preview HTML is on stage', async () => {
    await act(async () => {
      root.render(createElement(StudioV3Shell, shellProps()));
      await flush();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-play-btn"]')?.click();
    });
    expect(apiMocks.lastTheaterProps?.source).toEqual({ slug: 'biplane-skirmish' });
  });

  it('items 10, 11, 16: exposes New game, shows building card, and keeps drawer close in header', async () => {
    const onNavigate = vi.fn();
    const g1 = baseGame({ token: 'tok-1', slug: 'biplane-skirmish', lastKnownStatus: 'building', live: false });
    const g2 = baseGame({ token: 'tok-2', slug: 'unicorn-snap', title: 'Unicorn Snap' });
    const buildStatus: SubmissionStatus = { status: 'building', slug: 'biplane-skirmish', builder: 'platform' };

    await act(async () => {
      root.render(
        createElement(
          StudioV3Shell,
          shellProps({
            game: g1,
            shelfGames: [g1, g2],
            studioStatus: buildStatus,
            onNavigate,
            isCompact: false,
            stageHasHtml: false,
            stageRawHtml: null,
            stageNode: createElement(StudioStageCard, { status: buildStatus }),
            renderShelfSidebar: (_onSelect, onNewGame) =>
              createElement(
                'button',
                { type: 'button', 'data-testid': 'studio-v3-new-game', onClick: onNewGame },
                'Nowa gra',
              ),
          }),
        ),
      );
      await flush();
    });

    expect(host.querySelector('.studio-stage-card.is-assembling')?.textContent).toContain('Budowa gry trwa');
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-new-game"]')?.click();
      await flush();
    });
    expect(onNavigate).toHaveBeenCalledWith('/');

    await act(async () => {
      root.render(
        createElement(
          StudioV3Shell,
          shellProps({
            game: g1,
            shelfGames: [g1, g2],
            studioStatus: buildStatus,
            onNavigate,
            isCompact: true,
            stageHasHtml: false,
            stageRawHtml: null,
            stageNode: createElement(StudioStageCard, { status: buildStatus }),
            renderShelfSidebar: (_onSelect, onNewGame) =>
              createElement(
                'button',
                { type: 'button', 'data-testid': 'studio-v3-new-game', onClick: onNewGame },
                'Nowa gra',
              ),
          }),
        ),
      );
      await flush();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-drawer-open"]')?.click();
    });
    const drawer = document.body.querySelector('[data-testid="studio-v3-mobile-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.querySelector('.studio-v3-drawer-head [data-testid="studio-v3-drawer-close"]')).not.toBeNull();
    expect(drawer!.querySelector('.modal-close-btn')).toBeNull();
  });
});
