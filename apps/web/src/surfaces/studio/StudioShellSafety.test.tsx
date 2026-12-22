// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { EditorDefinition } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';

const apiMocks = vi.hoisted(() => ({
  fetchGameEditor: vi.fn(),
  sealPreview: vi.fn(),
  handoffToPlatform: vi.fn(),
  submitFeedback: vi.fn(),
}));

vi.mock('../../studioApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return { ...actual, fetchGameEditor: apiMocks.fetchGameEditor };
});
vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    sealPreview: apiMocks.sealPreview,
    handoffToPlatform: apiMocks.handoffToPlatform,
    submitFeedback: apiMocks.submitFeedback,
  };
});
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
vi.mock('./studioStatusStore.js', () => ({
  pokeStudioStatus: vi.fn(),
  subscribeStudioStatus: vi.fn(() => () => {}),
}));
vi.mock('../../attachmentImages.js', () => ({
  toBase64PngList: vi.fn(async (items: string[]) => items),
}));

const { FeedbackPanel } = await import('./FeedbackPanel.js');
const { StudioContainer } = await import('./StudioContainer.js');
const { StudioEmptyShell } = await import('./StudioEmptyShell.js');
const { StudioShell } = await import('./StudioShell.js');
const { StudioSignedOutPanel } = await import('./StudioSignedOutPanel.js');

async function flush() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

function setTextarea(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

const SPEED_DEF: EditorDefinition = {
  version: 1,
  params: { speed: { type: 'int', label: { en: 'Speed', pl: 'Prędkość' }, default: 5, min: 1, max: 10 } },
  content: {},
};

function baseGame(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    createdAt: '2026-12-20T00:00:00Z',
    lastKnownStatus: 'published',
    editable: true,
    codeSurface: true,
    publishedAt: '2026-12-20T00:00:00Z',
    publishedVersion: '20261220-3fa9c1',
    viewerRole: 'owner',
    ...overrides,
  };
}

function shellProps(overrides: Record<string, unknown> = {}) {
  const game = (overrides.game as StudioShelfGame | undefined) ?? baseGame();
  const status: SubmissionStatus = {
    status: 'published',
    slug: game.slug ?? undefined,
    recentBuilds: [
      { version: '20261221-8bc402', verdict: 'green', mode: 'preview', createdAt: '2026-12-21T00:00:00Z' },
    ],
  };
  return {
    game,
    shelfGames: [game],
    studioStatus: status,
    userHandle: 'marek_dev',
    tab: 'edit' as const,
    openTab: vi.fn(),
    onSelectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    isCompact: false,
    stageHasHtml: true,
    stageRawHtml: '<html></html>',
    stageNode: createElement('div', { 'data-testid': 'stage' }),
    threadNode: createElement('div', { 'data-testid': 'thread' }),
    renderShelfSidebar: () => createElement('div'),
    inviteInboxesNode: null,
    hasPendingInboxes: false,
    shareSlot: null,
    health: null,
    days: 7 as const,
    healthDays: [],
    truncated: false,
    scorecard: null,
    onDaysChange: vi.fn(),
    onOpenPlaytest: vi.fn(),
    onSelectPreviewVersion: vi.fn(),
    activePreviewVersion: null,
    playingVersion: '20261221-8bc402',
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

describe('Studio shell navigation, handoff, and composer safety', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('closes open submit confirm on browser Back and never fires sealPreview', async () => {
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: SPEED_DEF,
      content: { params: { speed: 5 } },
      draft: { content: { params: { speed: 6 } }, revision: 1, updatedAt: 'now' },
    });

    await act(async () => {
      root.render(createElement(StudioShell, shellProps({ tab: 'edit' })));
      await flush();
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')!.click();
      await flush();
    });
    expect(document.body.querySelector('.studio-submit-confirm-card')).not.toBeNull();

    await act(async () => {
      root.render(
        createElement(
          StudioShell,
          shellProps({
            tab: 'thread',
            studioStatus: { status: 'published', slug: 'biplane-skirmish' },
          }),
        ),
      );
      await flush();
    });

    expect(document.body.querySelector('.studio-submit-confirm-card')).toBeNull();
    expect(apiMocks.sealPreview).not.toHaveBeenCalled();
  });

  it('switches to platform using threadToken instead of stale activeGame.token and shows errors', async () => {
    apiMocks.handoffToPlatform.mockRejectedValueOnce(new Error('builder_locked'));
    const game = baseGame({ token: 'token-first' });
    const status: SubmissionStatus = {
      status: 'building',
      builder: 'self',
      stall: 'quiet',
      slug: game.slug ?? undefined,
    };

    const containerProps = {
      activeGame: game,
      shelfPending: false,
      shelfError: null,
      missingGame: false,
      shelfPages: { hasMore: false, pending: false, failed: false, loadMore: vi.fn() },
      games: [game],
      shelfGames: [game],
      visibleGames: [game],
      shelfListEmptyLabel: 'Empty',
      studioStatus: status,
      userHandle: 'marek_dev',
      selected: game.token,
      selectedRef: { current: game.token },
      setSelected: vi.fn(),
      setGames: vi.fn(),
      applyShelfPage: vi.fn(),
      abandonNotice: null,
      setAbandonNotice: vi.fn(),
      drawerOpen: false,
      setDrawerOpen: vi.fn(),
      tab: 'thread' as const,
      openTab: vi.fn(),
      selectGame: vi.fn(),
      onNavigate: vi.fn(),
      onPlay: vi.fn(),
      shelfIsDrawer: false,
      stageSource: {
        html: null,
        rawHtml: null,
        orientation: undefined,
        origin: { kind: 'empty', version: null },
        pushPreview: vi.fn(),
      },
      stageStatus: { kind: 'ready' as const },
      playtestGame: game,
      playtestPublished: true,
      posture: 'watch' as const,
      setPosture: vi.fn(),
      setStageStatus: vi.fn(),
      chatDraft: null,
      setChatDraft: vi.fn(),
      handoffToken: 'new-job',
      setHandoffToken: vi.fn(),
      newerStageWaiting: false,
      setNewerStageWaiting: vi.fn(),
      editorPushRef: { current: null },
      editorController: null,
      setEditorController: vi.fn(),
      setShownStageVersion: vi.fn(),
      threadToken: 'new-job',
      canShare: false,
      shareMenuOpen: false,
      setShareMenuOpen: vi.fn(),
      shareContainerRef: { current: null },
      shareTitle: game.title,
      shareIsLive: true,
      shelfSearchId: 's',
      shelfSearchRef: { current: null },
      shelfQuery: '',
      setShelfQuery: vi.fn(),
      shelfFilter: 'all' as const,
      setShelfFilter: vi.fn(),
      buildingCount: 1,
      liveCount: 1,
      shelfSummaryCount: 1,
      inviteInboxes: null,
      hasPendingInboxes: false,
      selectedHealth: null,
      days: 7 as const,
      setDays: vi.fn(),
      healthDays: [],
      truncated: false,
      selectedScorecard: null,
      activePreviewVersion: null,
      setActivePreviewVersion: vi.fn(),
      playingVersion: null,
      pendingCodeActions: null,
      setPendingCodeActions: vi.fn(),
      handleCodeActionsMenuCancelled: vi.fn(),
    };

    await act(async () => {
      root.render(createElement(StudioContainer, { props: containerProps as never }));
      await flush();
    });

    const switchBtn = host.querySelector<HTMLButtonElement>('[data-testid="studio-self-quiet-actions"] button');
    expect(switchBtn).not.toBeNull();
    await act(async () => {
      switchBtn!.click();
      await flush();
    });

    expect(apiMocks.handoffToPlatform).toHaveBeenCalledTimes(1);
    expect(apiMocks.handoffToPlatform).toHaveBeenCalledWith('new-job');
    expect(host.querySelector('[data-testid="studio-build-banner"] [role="alert"]')?.textContent).toContain(
      'builder_locked',
    );
  });

  it('preserves unsent text and attachments across mode switches, isolates games, clears on send', async () => {
    apiMocks.submitFeedback.mockResolvedValue({ roundStarted: true });
    const OrigFileReader = globalThis.FileReader;
    class SyncFileReader {
      result = 'data:image/png;base64,iVBORw0KGgo=';
      onload: ((e: { target: { result: string } }) => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.onload?.({ target: { result: this.result } });
      }
    }
    globalThis.FileReader = SyncFileReader as unknown as typeof FileReader;
    try {
      const renderWith = (tab: 'thread' | 'details', token: string) => {
        const game = baseGame({ token, title: `Game ${token}` });
        return createElement(
          StudioShell,
          shellProps({
            game,
            tab,
            mediaToken: token,
            threadNode: createElement(FeedbackPanel, {
              key: token,
              token,
              published: false,
              building: false,
              compact: true,
              onSent: vi.fn(),
            }),
          }),
        );
      };

      await act(async () => {
        root.render(renderWith('thread', 'tok-a'));
        await flush();
      });

      const textarea = () => host.querySelector<HTMLTextAreaElement>('.status-composer textarea')!;
      await act(async () => {
        setTextarea(textarea(), 'Dodaj poziom pod wodą');
        const fileInput = host.querySelector<HTMLInputElement>('input.hidden-file-input')!;
        const file = new File(['png'], 'reef.png', { type: 'image/png' });
        Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await flush();
      });
      expect(host.querySelectorAll('.status-composer-attachment-chip').length).toBe(1);

      await act(async () => {
        root.render(renderWith('details', 'tok-a'));
        await flush();
      });
      await act(async () => {
        root.render(renderWith('thread', 'tok-a'));
        await flush();
      });
      expect(textarea().value).toBe('Dodaj poziom pod wodą');
      expect(host.querySelectorAll('.status-composer-attachment-chip').length).toBe(1);

      await act(async () => {
        root.render(renderWith('thread', 'tok-b'));
        await flush();
      });
      expect(textarea().value).toBe('');
      expect(host.querySelectorAll('.status-composer-attachment-chip').length).toBe(0);

      await act(async () => {
        root.render(renderWith('thread', 'tok-a'));
        await flush();
      });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('.status-composer-send')!.click();
        await flush();
      });
      expect(apiMocks.submitFeedback).toHaveBeenCalledTimes(1);

      await act(async () => {
        root.render(renderWith('details', 'tok-a'));
        await flush();
      });
      await act(async () => {
        root.render(renderWith('thread', 'tok-a'));
        await flush();
      });
      expect(textarea().value).toBe('');
      expect(host.querySelectorAll('.status-composer-attachment-chip').length).toBe(0);
    } finally {
      globalThis.FileReader = OrigFileReader;
    }
  });

  it('routes New game to /create and renders StudioEntryHub for empty and signed-out states', async () => {
    const onNavigate = vi.fn();
    const g1 = baseGame({ token: 'tok-1', slug: 'game-1', title: 'Game 1' });
    const g2 = baseGame({ token: 'tok-2', slug: 'game-2', title: 'Game 2' });
    await act(async () => {
      root.render(
        createElement(
          StudioShell,
          shellProps({
            game: g1,
            shelfGames: [g1, g2],
            tab: 'thread',
            onNavigate,
            renderShelfSidebar: (_onSelect: (token: string) => void, onNewGame: () => void) =>
              createElement('button', { type: 'button', 'data-testid': 'studio-new-game', onClick: onNewGame }, 'New'),
          }),
        ),
      );
      await flush();
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-new-game"]')!.click();
      await flush();
    });
    expect(onNavigate).toHaveBeenCalledWith('/create');

    // Zero-games StudioEmptyShell renders StudioEntryHub alongside pending invites.
    onNavigate.mockClear();
    await act(async () => {
      root.render(
        createElement(StudioEmptyShell, {
          shelfPending: false,
          shelfError: null,
          missingGame: false,
          hasGames: false,
          isCompact: false,
          drawerOpen: false,
          onDrawerOpenChange: vi.fn(),
          hasPendingInboxes: true,
          abandonNotice: null,
          onDismissAbandonNotice: vi.fn(),
          shelfSidebarNode: null,
          inviteInboxesNode: createElement('div', { 'data-testid': 'zero-game-invite' }, 'Invite'),
          onNavigate,
        }),
      );
      await flush();
    });
    expect(host.querySelector('.studio-hub')).not.toBeNull();
    expect(host.querySelector('[data-testid="zero-game-invite"]')).not.toBeNull();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.studio-hub-primary')!.click();
    });
    expect(onNavigate).toHaveBeenCalledWith('/create');

    // Signed-out panel renders StudioEntryHub with /connect and / actions.
    onNavigate.mockClear();
    const setAuthOpen = vi.fn();
    await act(async () => {
      root.render(createElement(StudioSignedOutPanel, { authOpen: false, setAuthOpen, onNavigate }));
      await flush();
    });
    expect(host.querySelector('.studio-hub')).not.toBeNull();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.studio-hub-secondary')!.click();
    });
    expect(onNavigate).toHaveBeenCalledWith('/connect');
  });
});
