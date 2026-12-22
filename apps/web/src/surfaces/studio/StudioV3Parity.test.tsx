// @vitest-environment jsdom

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorContentPush } from '../../editorBridge.js';
import i18n from '../../i18n/index.js';
import type { EditorDefinition } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { VisitSession, setVisitSessionForTesting, type VisitTelemetrySend } from '../../visitTelemetry.js';
import type { StudioV3ContainerProps } from './StudioV3Container.js';

const mocks = vi.hoisted(() => ({
  fetchGameEditor: vi.fn(),
  putEditorDraft: vi.fn(),
  fetchIncomingEditorInvites: vi.fn(),
  respondToEditorInvite: vi.fn(),
  fetchIncomingTransfers: vi.fn(),
  respondToTransfer: vi.fn(),
  lastStageTelemetry: null as null | { enabled: boolean },
  lastTheaterOnExit: null as null | (() => void),
  postToGameFrame: vi.fn(() => true),
}));

vi.mock('../../frameMessage.js', async () => {
  const actual = await vi.importActual<typeof import('../../frameMessage.js')>('../../frameMessage.js');
  return { ...actual, postToGameFrame: mocks.postToGameFrame };
});

vi.mock('../../studioApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return { ...actual, fetchGameEditor: mocks.fetchGameEditor, putEditorDraft: mocks.putEditorDraft };
});
vi.mock('../../editorInviteApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../editorInviteApi.js')>('../../editorInviteApi.js');
  return {
    ...actual,
    fetchIncomingEditorInvites: mocks.fetchIncomingEditorInvites,
    respondToEditorInvite: mocks.respondToEditorInvite,
  };
});
vi.mock('../../transferApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../transferApi.js')>('../../transferApi.js');
  return {
    ...actual,
    fetchIncomingTransfers: mocks.fetchIncomingTransfers,
    respondToTransfer: mocks.respondToTransfer,
  };
});
vi.mock('../../gamePlayer.js', async () => {
  const actual = await vi.importActual<typeof import('../../gamePlayer.js')>('../../gamePlayer.js');
  return {
    ...actual,
    useGameTelemetry: (_s: string, _r: unknown, enabled: boolean) => {
      mocks.lastStageTelemetry = { enabled };
    },
  };
});
vi.mock('./StudioShotToasts.js', () => ({
  StudioShotToasts: (props: { onOpenMedia?: () => void }) =>
    createElement('button', { type: 'button', 'data-testid': 'mock-shot-toast', onClick: props.onOpenMedia }),
}));
vi.mock('./SubmissionStatusView.js', () => ({
  SubmissionStatusView: (props: { onOpenConnect?: () => void }) =>
    createElement(
      'button',
      { type: 'button', 'data-testid': 'mock-open-connect', onClick: props.onOpenConnect },
      'Podłącz agenta',
    ),
}));
vi.mock('../../GameTheater.js', () => ({
  GameTheater: (props: { onExit: () => void }) => {
    mocks.lastTheaterOnExit = props.onExit;
    return createElement('div', { 'data-testid': 'mock-theater' });
  },
}));
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({
    user: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev', studioRedesign: true },
    logout: vi.fn(),
    deleteAccount: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn(), noteStudioInteraction: vi.fn() }));
vi.mock('./StudioConnectGuide.js', () => ({
  StudioConnectGuide: () => createElement('div', { 'data-testid': 'mock-connect-guide' }, 'CLI guide'),
}));
vi.mock('./StudioDetailsBuildProgress.js', () => ({
  StudioDetailsBuildProgress: () => createElement('div', { 'data-testid': 'mock-build-history' }, 'History'),
}));
vi.mock('./StudioDetailsMedia.js', () => ({
  StudioDetailsMedia: () => createElement('div', { 'data-testid': 'mock-media' }, 'Media'),
}));

const { StudioEditorInviteInbox } = await import('./StudioEditorInviteInbox.js');
const { StudioTransferInbox } = await import('./StudioTransferInbox.js');
const { StudioV3Container } = await import('./StudioV3Container.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function setRange(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeGame(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    createdAt: '2026-12-19T00:00:00Z',
    lastKnownStatus: 'published',
    publishedAt: '2026-12-20T00:00:00Z',
    editable: true,
    codeSurface: true,
    ...overrides,
  };
}

function makeContainerProps(overrides: Partial<StudioV3ContainerProps> = {}): StudioV3ContainerProps {
  const g1 = makeGame();
  const g2 = makeGame({ token: 'tok-2', slug: 'unicorn-snap', title: 'Unicorn Snap' });
  const editorPushRef = { current: null as EditorContentPush | null };
  return {
    activeGame: g1,
    shelfPending: false,
    shelfError: null,
    missingGame: false,
    shelfPages: { hasMore: false, pending: false, failed: false, loadMore: vi.fn() },
    games: [g1, g2],
    shelfGames: [g1, g2],
    visibleGames: [g1, g2],
    shelfListEmptyLabel: '',
    studioStatus: { status: 'published', slug: 'biplane-skirmish', builder: 'platform' } as SubmissionStatus,
    userHandle: 'marek_dev',
    selected: 'tok-1',
    selectedRef: { current: 'tok-1' },
    setSelected: vi.fn(),
    setGames: vi.fn(),
    applyShelfPage: vi.fn(),
    abandonNotice: null,
    setAbandonNotice: vi.fn(),
    v3DrawerOpen: false,
    setV3DrawerOpen: vi.fn(),
    tab: 'thread',
    openTab: vi.fn(),
    selectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    shelfIsDrawer: false,
    stageSource: {
      html: '<html><body>game</body></html>',
      rawHtml: '<html><body>game</body></html>',
      origin: { kind: 'delivered', version: '20261220-3fa9c1', at: null, versionLabel: null },
      pushPreview: vi.fn(),
    },
    stageStatus: { kind: 'ready' },
    playtestGame: g1,
    playtestPublished: true,
    posture: 'watch',
    setPosture: vi.fn(),
    setStageStatus: vi.fn(),
    setChatDraft: vi.fn(),
    chatDraft: null,
    setNewerStageWaiting: vi.fn(),
    newerStageWaiting: false,
    setHandoffToken: vi.fn(),
    handoffToken: null,
    editorPushRef,
    editorController: null,
    setEditorController: vi.fn(),
    notePlayChromeActivity: vi.fn(),
    setShownStageVersion: vi.fn(),
    threadToken: 'tok-1',
    canShare: false,
    shareMenuOpen: false,
    setShareMenuOpen: vi.fn(),
    shareContainerRef: { current: null },
    shareTitle: 'Share',
    shareIsLive: true,
    shelfSearchId: 'shelf-search',
    shelfSearchRef: { current: null! },
    shelfQuery: '',
    setShelfQuery: vi.fn(),
    shelfFilter: 'all',
    setShelfFilter: vi.fn(),
    buildingCount: 0,
    liveCount: 2,
    shelfSummaryCount: 2,
    inviteInboxes: null,
    hasPendingInboxes: false,
    selectedHealth: null,
    days: 7,
    setDays: vi.fn(),
    healthDays: null,
    truncated: false,
    selectedScorecard: null,
    activePreviewVersion: null,
    setActivePreviewVersion: vi.fn(),
    playingVersion: null,
    pendingCodeActions: null,
    setPendingCodeActions: vi.fn(),
    handleCodeActionsMenuCancelled: vi.fn(),
    ...overrides,
  };
}

describe('Studio Part A parity features (A.1–A.8)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    mocks.lastStageTelemetry = null;
    mocks.lastTheaterOnExit = null;
    mocks.putEditorDraft.mockResolvedValue({ revision: 1, updatedAt: 'now' });
    mocks.fetchIncomingEditorInvites.mockResolvedValue([]);
    mocks.fetchIncomingTransfers.mockResolvedValue([]);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setVisitSessionForTesting(null);
  });

  it('A.1: pushes live param edit into stage iframe in watch-posture Edit mode', async () => {
    const def: EditorDefinition = {
      version: 1,
      params: { speed: { type: 'int', min: 1, max: 10, default: 5, label: { en: 'Speed', pl: 'Prędkość' } } },
      content: {},
    };
    mocks.fetchGameEditor.mockResolvedValue({ definition: def, content: { params: { speed: 5 } }, draft: null });
    const editorPushRef = { current: null as EditorContentPush | null };

    // In watch-posture Build mode (not editing), editor bridge stays inactive.
    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({ tab: 'thread', posture: 'watch', editorPushRef }),
        }),
      );
      await flush();
    });
    expect(editorPushRef.current).toBeNull();

    // In Edit mode, editing activates bridge and slider pushes live.
    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({ tab: 'edit', posture: 'watch', editorPushRef }),
        }),
      );
      await flush();
    });
    const iframe = host.querySelector<HTMLIFrameElement>('iframe')!;
    expect(editorPushRef.current).not.toBeNull();
    mocks.postToGameFrame.mockClear();

    const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    await act(async () => {
      setRange(slider, '9');
      await flush();
    });
    expect(mocks.postToGameFrame).toHaveBeenCalledWith(
      iframe,
      expect.objectContaining({
        ns: 'gdp',
        v: 1,
        t: 'editor:content',
        content: expect.objectContaining({ params: { speed: 9 } }),
      }),
    );
  });

  it('A.2: renders Load more in desktop rail and mobile drawer with pending and error states', async () => {
    const loadMore = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({
            shelfPages: { hasMore: true, pending: false, failed: true, loadMore },
            shelfIsDrawer: false,
          }),
        }),
      );
      await flush();
    });
    expect(host.querySelector('[data-testid="studio-shelf-load-more"] [role="alert"]')).not.toBeNull();
    host.querySelector<HTMLButtonElement>('[data-testid="studio-shelf-load-more"] button')?.click();
    expect(loadMore).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({
            shelfPages: { hasMore: true, pending: true, failed: false, loadMore },
            shelfIsDrawer: true,
            v3DrawerOpen: true,
          }),
        }),
      );
      await flush();
    });
    const drawer = document.body.querySelector('[data-testid="studio-v3-mobile-drawer"]');
    expect(drawer?.querySelector('[data-testid="studio-shelf-load-more"] [role="status"]')).not.toBeNull();
  });

  it('A.3: renders loading, error, empty shelf with invites, and missing game inside new shell', async () => {
    await act(async () => {
      root.render(
        createElement(StudioV3Container, { props: makeContainerProps({ activeGame: null, shelfPending: true }) }),
      );
    });
    expect(host.querySelector('[data-testid="studio-v3-shell"] .studio-shell-pending')).not.toBeNull();
    expect(host.querySelector('.studio-panel')).toBeNull();

    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({ activeGame: null, shelfError: 'Błąd listy' }),
        }),
      );
    });
    expect(host.querySelector('[data-testid="studio-v3-shell"] .studio-error')?.textContent).toContain('Błąd listy');

    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({
            activeGame: null,
            games: [],
            shelfGames: [],
            visibleGames: [],
            inviteInboxes: createElement('div', { 'data-testid': 'zero-invites' }, 'Zaproszenie'),
          }),
        }),
      );
    });
    expect(host.querySelector('.studio-empty-state [data-testid="zero-invites"]')).not.toBeNull();

    await act(async () => {
      root.render(
        createElement(StudioV3Container, { props: makeContainerProps({ activeGame: null, missingGame: true }) }),
      );
    });
    expect(host.querySelector('[data-testid="studio-v3-project-rail"]')).not.toBeNull();
    expect(host.querySelector('.studio-error')).not.toBeNull();
  });

  it('A.4 & A.5: covers stage and disables telemetry under GameTheater, and renders dismissible abandonNotice', async () => {
    const setAbandonNotice = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioV3Container, {
          props: makeContainerProps({
            posture: 'play',
            abandonNotice: 'Biplane Skirmish',
            setAbandonNotice,
          }),
        }),
      );
      await flush();
    });
    expect(host.querySelector('.studio-abandon-notice')?.textContent).toContain('Biplane Skirmish');
    host.querySelector<HTMLButtonElement>('.studio-abandon-notice__close')?.click();
    expect(setAbandonNotice).toHaveBeenCalledWith(null);

    expect(host.querySelector('.studio-stage.is-covered')).toBeNull();
    expect(mocks.lastStageTelemetry?.enabled).toBe(true);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-play-btn"]')?.click();
    });
    expect(host.querySelector('.studio-stage.is-covered')).not.toBeNull();
    expect(mocks.lastStageTelemetry?.enabled).toBe(false);

    await act(async () => {
      mocks.lastTheaterOnExit?.();
    });
    expect(host.querySelector('.studio-stage.is-covered')).toBeNull();
    expect(mocks.lastStageTelemetry?.enabled).toBe(true);
  });

  it('A.6 & A.8: Connect agent opens Manage CLI tab and shot toast opens Versions tab', async () => {
    function Harness() {
      const [tab, setTab] = useState<'thread' | 'details'>('thread');
      return createElement(StudioV3Container, {
        props: makeContainerProps({
          tab,
          openTab: (next) => {
            if (next === 'thread' || next === 'details') setTab(next);
          },
        }),
      });
    }
    await act(async () => {
      root.render(createElement(Harness));
      await flush();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="mock-open-connect"]')?.click();
      await flush();
    });
    expect(host.querySelector('[data-testid="studio-manage-tab-cli"]')?.getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-mode-build"]')?.click();
      await flush();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="mock-shot-toast"]')?.click();
      await flush();
    });
    expect(host.querySelector('[data-testid="studio-manage-tab-versions"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('A.7: tracks inbox visibility on mobile drawer and clears menu dot once last invite is handled', async () => {
    const batches: Parameters<VisitTelemetrySend>[0][] = [];
    const session = new VisitSession(
      'a7-visit',
      0,
      (b) => batches.push(b),
      () => 10,
    );
    setVisitSessionForTesting(session);
    mocks.fetchIncomingTransfers.mockResolvedValue([
      { slug: 'sky-race', invitationId: 'inv-1', status: 'pending', counterparty: { profileName: 'Ala' } },
    ]);
    mocks.respondToTransfer.mockResolvedValue({ ok: true });

    function MobileInboxHarness() {
      const [drawerOpen, setDrawerOpen] = useState(false);
      const [editorCount, setEditorCount] = useState(0);
      const [transferCount, setTransferCount] = useState(0);
      const hasPending = editorCount + transferCount > 0;
      const inboxes = createElement(
        'div',
        null,
        createElement(StudioEditorInviteInbox, { visible: drawerOpen, onPendingCountChange: setEditorCount }),
        createElement(StudioTransferInbox, { visible: drawerOpen, onPendingCountChange: setTransferCount }),
      );
      return createElement(StudioV3Container, {
        props: makeContainerProps({
          shelfGames: [makeGame()],
          games: [makeGame()],
          visibleGames: [makeGame()],
          shelfIsDrawer: true,
          v3DrawerOpen: drawerOpen,
          setV3DrawerOpen: setDrawerOpen,
          inviteInboxes: inboxes,
          hasPendingInboxes: hasPending,
        }),
      });
    }

    await act(async () => {
      root.render(createElement(MobileInboxHarness));
      await flush();
    });
    // Badge dot appears while drawer is closed, without firing offer_shown yet.
    expect(host.querySelector('[data-testid="studio-v3-drawer-open"] .studio-v3-dot')).not.toBeNull();
    session.flush();
    expect(batches.flatMap((b) => b.events).filter((e) => e.type === 'transfer_step')).toHaveLength(0);

    // Opening drawer makes inbox visible -> offer_shown fires; rejecting clears dot.
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-drawer-open"]')?.click();
      await flush();
    });
    session.flush();
    expect(batches.flatMap((b) => b.events).some((e) => e.type === 'transfer_step' && e.step === 'offer_shown')).toBe(
      true,
    );
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-testid="studio-transfer-reject-sky-race"]')?.click();
      await flush();
    });
    expect(host.querySelector('[data-testid="studio-v3-drawer-open"] .studio-v3-dot')).toBeNull();
  });
});
