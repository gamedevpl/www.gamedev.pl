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
const { StudioShell } = await import('./StudioShell.js');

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

function shellProps(overrides: Partial<Parameters<typeof StudioShell>[0]> = {}): Parameters<typeof StudioShell>[0] {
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
    stageNode: createElement('div'),
    threadNode: createElement('div'),
    coverOf: () => undefined,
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

describe('Studio shell regressions (items 4, 10, 11)', () => {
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
      root.render(createElement(StudioShell, shellProps()));
      await flush();
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    });
    const playPublic = Array.from(document.body.querySelectorAll<HTMLElement>('.studio-cmd-item')).find((item) =>
      item.textContent?.includes(i18n.t('studioShell.playPublic')),
    );
    await act(async () => playPublic!.click());
    expect(apiMocks.lastTheaterProps?.source).toEqual({ slug: 'biplane-skirmish' });
  });

  it('items 10, 11: exposes New game and shows the building card', async () => {
    const onNavigate = vi.fn();
    const g1 = baseGame({ token: 'tok-1', slug: 'biplane-skirmish', lastKnownStatus: 'building', live: false });
    const g2 = baseGame({ token: 'tok-2', slug: 'unicorn-snap', title: 'Unicorn Snap' });
    const buildStatus: SubmissionStatus = { status: 'building', slug: 'biplane-skirmish', builder: 'platform' };

    await act(async () => {
      root.render(
        createElement(
          StudioShell,
          shellProps({
            game: g1,
            shelfGames: [g1, g2],
            studioStatus: buildStatus,
            onNavigate,
            isCompact: false,
            stageNode: createElement(StudioStageCard, { status: buildStatus }),
          }),
        ),
      );
      await flush();
    });

    expect(host.querySelector('.studio-stage-card.is-assembling')?.textContent).toContain('Budowa gry trwa');
    await act(async () => {
      host.querySelector<HTMLElement>('[data-testid="studio-new-game"]')?.click();
      await flush();
    });
    expect(onNavigate).toHaveBeenCalledWith('/create');
  });
});
