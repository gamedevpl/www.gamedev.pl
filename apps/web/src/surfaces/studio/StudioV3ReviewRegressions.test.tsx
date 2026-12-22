// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { isStudioV3Enabled } from './useStudioV3Flag.js';

const apiMocks = vi.hoisted(() => ({
  fetchMyProfile: vi.fn(),
  getCreatorAgentKey: vi.fn(),
  listOAuthGrants: vi.fn(),
  lastTheaterProps: null as null | { source: unknown; badge?: { label?: string } },
  authUser: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev', studioRedesign: true } as {
    uid: string;
    name: string;
    handle?: string | null;
    admin?: boolean;
    studioRedesign?: boolean;
  },
}));

vi.mock('../../creatorProfileApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../creatorProfileApi.js')>('../../creatorProfileApi.js');
  return { ...actual, fetchMyProfile: apiMocks.fetchMyProfile };
});
vi.mock('./connectApi.js', async () => {
  const actual = await vi.importActual<typeof import('./connectApi.js')>('./connectApi.js');
  return { ...actual, getCreatorAgentKey: apiMocks.getCreatorAgentKey, listOAuthGrants: apiMocks.listOAuthGrants };
});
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
  useAuth: () => ({ user: apiMocks.authUser, logout: vi.fn(), deleteAccount: vi.fn(), refreshUser: vi.fn() }),
}));
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn() }));

const { AccountSettingsModal } = await import('../../AccountSettingsModal.js');
const { CreatorProfileEditDialog } = await import('../../CreatorProfileEditDialog.js');
const { NavHeaderUserBadge } = await import('../../NavHeaderUserBadge.js');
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

describe('PR 2291 shell & flag regressions (items 2, 4, 10, 11, 12, 16)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    apiMocks.lastTheaterProps = null;
    apiMocks.authUser = { uid: 'g:owner', name: 'Marek', handle: 'marek_dev', studioRedesign: true };
    apiMocks.fetchMyProfile.mockResolvedValue({
      handle: 'marek_dev',
      profileName: 'Marek',
      bio: '',
      avatarMode: 'letter',
      picture: null,
    });
    apiMocks.getCreatorAgentKey.mockResolvedValue({
      key: 'ck',
      keyGeneration: 1,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      fingerprint: '11111',
      authorizationHeader: 'Bearer ck',
      authorizationHeaderMasked: 'Bearer ····11111',
      revoked: false,
    });
    apiMocks.listOAuthGrants.mockResolvedValue([]);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('items 2 & 12: gates NavHeader, settings, and profile edit behind flag and lets ?studioV3=0 override admin', async () => {
    // Item 12: ?studioV3=0 persists after Studio URL canonicalization strips search.
    const adminUser = { uid: 'g:admin', tier: 'standard' as const, admin: true as const };
    expect(isStudioV3Enabled(adminUser)).toBe(true);
    window.history.replaceState(null, '', '/studio/biplane-skirmish?studioV3=0');
    expect(isStudioV3Enabled(adminUser)).toBe(false);
    window.history.replaceState(null, '', '/studio/biplane-skirmish/thread');
    expect(isStudioV3Enabled(adminUser)).toBe(false);
    sessionStorage.clear();
    expect(isStudioV3Enabled(adminUser)).toBe(true);
    localStorage.setItem('gdpl:studio-v3', '0');
    expect(isStudioV3Enabled(adminUser)).toBe(false);
    localStorage.clear();

    apiMocks.authUser = { uid: 'g:plain', name: 'Plain', handle: 'plain' };
    await act(async () => {
      root.render(
        createElement('div', null, [
          createElement(NavHeaderUserBadge, {
            key: 'nav',
            user: apiMocks.authUser as never,
            onStudio: vi.fn(),
            onOpenSettings: vi.fn(),
          }),
          createElement(AccountSettingsModal, { key: 'acc', isOpen: true, onClose: vi.fn() }),
          createElement(CreatorProfileEditDialog, {
            key: 'prof',
            isOpen: true,
            onClose: vi.fn(),
            onSaved: vi.fn(),
            onHandleChanged: vi.fn(),
          }),
        ]),
      );
      await flush();
    });
    expect(host.querySelector('[data-testid="avatar-menu-trigger"]')).toBeNull();
    expect(host.querySelector('a.user-name--profile')?.getAttribute('href')).toBe('/plain');
    expect(document.body.querySelector('.account-settings-modal-card--unified')).toBeNull();
    expect(document.body.querySelector('.edit-profile-modal-card')).not.toBeNull();

    apiMocks.authUser = { uid: 'g:pilot', name: 'Pilot', handle: 'pilot', studioRedesign: true };
    await act(async () => {
      root.render(
        createElement('div', null, [
          createElement(NavHeaderUserBadge, {
            key: 'nav',
            user: apiMocks.authUser as never,
            onStudio: vi.fn(),
            onOpenSettings: vi.fn(),
          }),
          createElement(AccountSettingsModal, { key: 'acc', isOpen: true, onClose: vi.fn() }),
        ]),
      );
      await flush();
    });
    expect(host.querySelector('[data-testid="avatar-menu-trigger"]')).not.toBeNull();
    expect(document.body.querySelector('.account-settings-modal-card--unified')).not.toBeNull();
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
