// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatorStudioView } from './CreatorStudioView.js';
import { parsePathRoute } from '../../core/router.js';
import i18n from '../../i18n/index.js';
import type { StudioGame, StudioGamesResponse, StudioScorecard } from '../../studioApi.js';

const abandonSubmission = vi.fn();
const deleteGame = vi.fn();
const unpublishGame = vi.fn();
const fetchStudioGames = vi.fn();
const fetchStudioHealth = vi.fn();
const fetchStudioScorecards = vi.fn();
const fetchStudioSuggestions = vi.fn();
const approveSuggestion = vi.fn();
const dismissSuggestion = vi.fn();
const fetchGameAutonomy = vi.fn();
const setGameAutonomy = vi.fn();
const setDraftShared = vi.fn();
let authUser: { uid: string; name: string } | null = null;

vi.mock('../../AuthContext', () => ({
  useAuth: () => ({ user: authUser, logout: vi.fn() }),
}));

vi.mock('../../submissionApi', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    getSubmissionStatus: vi.fn(async () => ({ media: [] })),
    abandonSubmission: (...args: unknown[]) => abandonSubmission(...args),
    unpublishGame: (...args: unknown[]) => unpublishGame(...args),
    deleteGame: (...args: unknown[]) => deleteGame(...args),
  };
});

vi.mock('../../studioApi', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return {
    ...actual,
    fetchStudioGames: (...args: unknown[]) => fetchStudioGames(...args),
    fetchStudioHealth: (...args: unknown[]) => fetchStudioHealth(...args),
    fetchStudioScorecards: (...args: unknown[]) => fetchStudioScorecards(...args),
    fetchStudioSuggestions: (...args: unknown[]) => fetchStudioSuggestions(...args),
    approveSuggestion: (...args: unknown[]) => approveSuggestion(...args),
    dismissSuggestion: (...args: unknown[]) => dismissSuggestion(...args),
    fetchGameAutonomy: (...args: unknown[]) => fetchGameAutonomy(...args),
    setGameAutonomy: (...args: unknown[]) => setGameAutonomy(...args),
    setDraftShared: (...args: unknown[]) => setDraftShared(...args),
    submitImprovement: vi.fn(),
  };
});

// jsdom lacks the native dialog methods.
beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

function studioShelf(games: StudioGame[], truncated = false, totalGames?: number): StudioGamesResponse {
  return { games, truncated, totalGames: totalGames ?? games.length };
}

function manyGames(count: number): StudioGame[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, index) => {
    const recentIso = new Date(now - index * 3600_000).toISOString();
    return {
      token: `token-${index}`,
      title: index === 3 ? 'Sky Dodge' : `Game ${index + 1}`,
      createdAt: recentIso,
      lastActivityAt: recentIso,
      lastKnownStatus: index % 4 === 0 ? 'building' : 'published',
      ...(index % 4 === 0 ? {} : { slug: `game-${index + 1}`, publishedAt: recentIso }),
    };
  });
}

const INITIAL_INNER_WIDTH = window.innerWidth;
const mountedRoots: Array<ReturnType<typeof createRoot>> = [];

function cleanupMountedRoots() {
  while (mountedRoots.length > 0) {
    const root = mountedRoots.pop()!;
    try {
      act(() => root.unmount());
    } catch {
      // Already unmounted inside the test body.
    }
  }
  Object.defineProperty(window, 'innerWidth', { value: INITIAL_INNER_WIDTH, configurable: true });
  document.body.style.overflow = '';
  document.body.innerHTML = '';
}

async function renderStudio(props: Partial<Parameters<typeof CreatorStudioView>[0]> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onNavigate = props.onNavigate ?? vi.fn();
  await act(async () => {
    root.render(
      createElement(CreatorStudioView, {
        onNavigate,
        onPlay: vi.fn(),
        ...props,
      }),
    );
  });
  await act(async () => {
    await fetchStudioGames.mock.results[0]?.value;
    await fetchStudioHealth.mock.results[0]?.value;
    await fetchStudioScorecards.mock.results[0]?.value;
    await fetchStudioSuggestions.mock.results[0]?.value;
  });
  const rerender = async (next: Partial<Parameters<typeof CreatorStudioView>[0]>) => {
    await act(async () => {
      root.render(createElement(CreatorStudioView, { onNavigate, onPlay: vi.fn(), ...props, ...next }));
    });
    await act(async () => {
      await Promise.resolve();
    });
  };
  return { container, root, onNavigate, rerender };
}

function followStudioNavigation(root: ReturnType<typeof createRoot>, onNavigate: (path: string) => void) {
  vi.mocked(onNavigate).mockImplementation((path) => {
    window.history.replaceState(null, '', path);
    const route = parsePathRoute(path);
    if (route.view !== 'studio') return;
    const { game: selectedGame, tab: selectedTab, manageTab: selectedManageTab } = route;
    root.render(
      createElement(CreatorStudioView, { onNavigate, onPlay: vi.fn(), selectedGame, selectedTab, selectedManageTab }),
    );
  });
}

describe('CreatorStudioView', () => {
  beforeEach(() => {
    authUser = null;
    abandonSubmission.mockReset();
    abandonSubmission.mockResolvedValue(undefined);
    deleteGame.mockReset();
    deleteGame.mockResolvedValue(undefined);
    fetchStudioGames.mockReset();
    fetchStudioHealth.mockReset();
    fetchStudioHealth.mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset();
    fetchStudioScorecards.mockResolvedValue([]);
    fetchStudioSuggestions.mockReset();
    fetchStudioSuggestions.mockResolvedValue([]);
    approveSuggestion.mockReset();
    dismissSuggestion.mockReset();
    fetchGameAutonomy.mockReset();
    fetchGameAutonomy.mockRejectedValue(new Error('not owned'));
    setGameAutonomy.mockReset();
    setDraftShared.mockReset();
  });

  afterEach(() => {
    cleanupMountedRoots();
  });

  it('prompts unsigned visitors to sign in', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');

    const { container, root } = await renderStudio();

    expect(container.textContent).toContain('Creator Studio');
    expect(container.textContent).toMatch(/Sign in/i);

    root.unmount();
  });

  it('claims the app shell while the shelf loads so the footer does not flash', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };

    let resolveGames!: (value: StudioGamesResponse) => void;
    fetchStudioGames.mockReturnValue(
      new Promise<StudioGamesResponse>((resolve) => {
        resolveGames = resolve;
      }),
    );

    const container = document.createElement('div');
    // Match the app shell targeted by the footer's :has() selector.
    const app = document.createElement('div');
    app.className = 'app';
    const content = document.createElement('div');
    content.className = 'content';
    const footer = document.createElement('footer');
    footer.className = 'site-footer';
    app.append(content, footer);
    document.body.appendChild(app);
    content.appendChild(container);

    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(CreatorStudioView, { onNavigate: vi.fn(), onPlay: vi.fn() }));
    });

    expect(container.querySelector('.studio-shell-pending')).toBeTruthy();
    expect(container.textContent).toContain('Loading your games…');
    // jsdom exposes the shell marker without applying its stylesheet.
    expect(app.querySelector('.studio-shell-pending')).toBeTruthy();

    await act(async () => {
      resolveGames(studioShelf(manyGames(2)));
      await fetchStudioGames.mock.results[0]?.value;
      await fetchStudioHealth.mock.results[0]?.value;
    });

    expect(container.querySelector('.studio-shell-pending')).toBeFalsy();
    expect(container.querySelector('[data-testid="studio-shell"]')).toBeTruthy();
    expect(container.querySelector('.studio-game-title')?.textContent).toBeTruthy();

    root.unmount();
    app.remove();
    authUser = null;
  });

  it('adds search and filters once the shelf has many games', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    const games = manyGames(10);
    const older = { ...games[0]!, title: games[0]!.title, slug: 'older-project', token: 'older' };
    fetchStudioGames
      .mockResolvedValueOnce({ ...studioShelf(games, true, 11), nextCursor: 'page-2' })
      .mockResolvedValueOnce(studioShelf([games[0]!, older], false, 11));

    const { container, root } = await renderStudio();

    expect(container.querySelector('.studio-shelf-count')?.textContent).toMatch(/10 of 11/i);
    expect(container.querySelector('input[type="search"]')).toBeTruthy();
    expect(container.textContent).toContain('Needs attention');
    expect(container.textContent).toContain('Live');
    expect(container.querySelectorAll('.studio-shelf-item').length).toBe(10);

    const attentionFilter = Array.from(container.querySelectorAll('.studio-shelf-filter')).find((button) =>
      button.textContent?.startsWith('Needs attention'),
    );
    expect(attentionFilter).toBeTruthy();

    await act(async () => {
      attentionFilter!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const items = Array.from(container.querySelectorAll('.studio-shelf-item'));
    expect(fetchStudioGames).toHaveBeenCalledWith(undefined, 'page-2');
    expect(items.length).toBe(4);
    expect(container.querySelector('.studio-shelf-count')?.textContent).toMatch(/4 of 11/i);
    expect(container.querySelectorAll('.studio-shelf-identifier')).toHaveLength(2);
    expect(items.find((item) => item.textContent?.includes('older-project'))).toBeTruthy();
    expect(items.every((item) => item.textContent?.includes('Writing code'))).toBe(true);

    root.unmount();
  });

  it('lists one shelf row per game when a live title has an improve tip', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'live-mw',
          title: 'Miniature Warfare 2D',
          slug: 'miniature-warfare-2d',
          createdAt: '2026-07-01T00:00:00.000Z',
          lastKnownStatus: 'published',
          publishedAt: '2026-07-01T00:00:00.000Z',
        },
        {
          token: 'tip-mw',
          title: 'Miniature Warfare 2D',
          slug: 'miniature-warfare-2d',
          createdAt: new Date(Date.now() - 3600_000).toISOString(),
          lastKnownStatus: 'building',
        },
        {
          token: 'live-gts',
          title: 'Global Thermonuclear Strategy',
          slug: 'global-thermonuclear-strategy',
          createdAt: '2026-07-02T00:00:00.000Z',
          lastKnownStatus: 'published',
          publishedAt: '2026-07-02T00:00:00.000Z',
        },
        {
          token: 'tip-gts',
          title: 'Global Thermonuclear Strategy',
          slug: 'global-thermonuclear-strategy',
          createdAt: new Date(Date.now() - 1800_000).toISOString(),
          lastKnownStatus: 'building',
        },
        {
          token: 'live-tv',
          title: 'A game tycoon like where I run a tv busi',
          slug: 'tv-tycoon',
          createdAt: '2026-07-03T00:00:00.000Z',
          lastKnownStatus: 'published',
          publishedAt: '2026-07-03T00:00:00.000Z',
        },
      ]),
    );

    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });

    const { container, root } = await renderStudio({ selectedGame: 'miniature-warfare-2d' });

    // Collapsed tip+live pairs → 3 shelf rows. Open the phone drawer to count them.
    const openDrawer = container.querySelector('[data-testid="studio-drawer-open"]');
    expect(openDrawer).toBeTruthy();
    await act(async () => {
      openDrawer!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const drawer = container.querySelector('[data-testid="studio-mobile-drawer"]');
    expect(drawer?.textContent).toMatch(/3 games/i);
    expect(drawer?.querySelectorAll('.studio-shelf-item').length).toBe(3);
    expect(drawer?.textContent).toMatch(/Needs attention\s*2/);
    expect(drawer?.textContent).toMatch(/Live\s*3/);

    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    root.unmount();
  });

  it('closes the mobile drawer on Escape while playing without exiting play posture', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(6)));
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });

    const { container, root } = await renderStudio({ selectedGame: 'game-2', selectedPosture: 'play' });

    const openDrawer = container.querySelector('[data-testid="studio-drawer-open"]');
    expect(openDrawer).toBeTruthy();
    await act(async () => {
      openDrawer!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="studio-mobile-drawer"]')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(container.querySelector('[data-testid="studio-mobile-drawer"]')).toBeNull();
    expect(container.querySelector('.studio-stage')?.classList.contains('is-play')).toBe(true);

    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    root.unmount();
    authUser = null;
  });

  it('locks body scroll while the phone shelf drawer is open', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(6)));
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });

    const { container, root } = await renderStudio();

    expect(container.querySelector('[data-testid="studio-mobile-drawer"]')).toBeNull();

    const openDrawer = container.querySelector<HTMLButtonElement>('[data-testid="studio-drawer-open"]');
    expect(openDrawer).toBeTruthy();
    openDrawer!.focus();
    await act(async () => {
      openDrawer!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="studio-mobile-drawer"]')).not.toBeNull();
    expect(document.body.style.overflow).toBe('hidden');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(document.body.style.overflow).not.toBe('hidden');
    expect(container.querySelector('[data-testid="studio-mobile-drawer"]')).toBeNull();
    expect(document.activeElement).toBe(openDrawer);

    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    root.unmount();
  });

  it('persists the selected tab in the URL', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(2)));
    window.history.replaceState(null, '', '/studio/token-0');

    const { container, root, onNavigate } = await renderStudio({ selectedGame: 'token-0' });

    const manageMode = container.querySelector<HTMLButtonElement>('[data-testid="studio-mode-manage"]');
    expect(manageMode).toBeTruthy();

    await act(async () => {
      manageMode!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onNavigate).toHaveBeenCalledWith('/studio/token-0/details');
    expect(container.querySelector('[data-testid="studio-manage-panel"]')).not.toBeNull();

    root.unmount();
  });

  it('exposes draft share in the top bar for drafts and published games', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    setDraftShared.mockResolvedValue({ shared: true, slug: 'tv-tycoon' });
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
        },
        {
          token: 'token-live',
          title: 'Live Game',
          createdAt: '2026-07-30T08:00:00.000Z',
          lastKnownStatus: 'published',
          slug: 'live-game',
          publishedAt: '2026-07-31T09:00:00.000Z',
        },
      ]),
    );
    window.history.replaceState(null, '', '/studio/tv-tycoon');

    const { container, root, rerender } = await renderStudio({ selectedGame: 'tv-tycoon' });

    const shareBtn = container.querySelector<HTMLButtonElement>('[data-testid="studio-head-share"]');
    expect(shareBtn).not.toBeNull();
    expect(container.querySelector('.studio-head-share-popover')).toBeNull();

    await act(async () => {
      shareBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('.studio-head-share-popover .studio-share-toggle')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('.studio-head-share-popover')).toBeNull();

    await act(async () => {
      shareBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      container
        .querySelector('.studio-head-share-popover .studio-share-toggle')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(setDraftShared).toHaveBeenCalledWith('token-draft', true);

    // Published games keep sharing their permalink without a draft switch.
    await rerender({ selectedGame: 'live-game' });
    const liveShare = container.querySelector<HTMLButtonElement>('[data-testid="studio-head-share"]');
    expect(liveShare).not.toBeNull();
    await act(async () => {
      liveShare!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-head-share-popover .studio-share-toggle')).toBeNull();
    expect(container.querySelector('.studio-head-share-popover .inline-link')?.textContent).toContain(
      '/play/live-game',
    );

    root.unmount();
  });

  it('closes the share popover on an outside tap, not just Escape', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
        },
      ]),
    );
    window.history.replaceState(null, '', '/studio/tv-tycoon');

    const { container, root } = await renderStudio({ selectedGame: 'tv-tycoon' });

    const shareBtn = container.querySelector<HTMLButtonElement>('[data-testid="studio-head-share"]');
    await act(async () => {
      shareBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-head-share-popover')).not.toBeNull();

    // No Escape key on a phone — an outside tap dismisses it too.
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('.studio-head-share-popover')).toBeNull();

    root.unmount();
  });

  it('restores in-place playtest posture on legacy playtest routes and exits on mode switch', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(2)));
    window.history.replaceState(null, '', '/studio/token-0/playtest');

    // Legacy playtest links restore play posture in place, not full-screen theater.
    const { container, root } = await renderStudio({
      selectedGame: 'token-0',
      selectedPosture: 'play',
    });

    expect(container.querySelector('.studio-stage')?.classList.contains('is-play')).toBe(true);
    expect(document.body.querySelector('.game-theater')).toBeNull();

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="studio-mode-manage"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="studio-mode-build"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-stage')?.classList.contains('is-watch')).toBe(true);

    root.unmount();
  });

  it('opening Code while playing drops back to watch posture instead of playing invisibly behind it', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-coded',
          title: 'Comet Courier',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'comet-courier',
          codeSurface: true,
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: 'token-coded', selectedPosture: 'play' });
    expect(container.querySelector('.studio-stage')?.classList.contains('is-play')).toBe(true);

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="studio-mode-edit"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const codeSubtab = container.querySelector<HTMLButtonElement>('[data-testid="studio-subtab-code"]');
    expect(codeSubtab).not.toBeNull();
    await act(async () => {
      codeSubtab!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('.studio-stage')?.classList.contains('is-watch')).toBe(true);
    expect(codeSubtab?.getAttribute('aria-selected')).toBe('true');

    root.unmount();
  });

  it('re-selecting the already-open game from the shelf keeps the current tab, Code included', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-coded',
          title: 'Comet Courier',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'comet-courier',
          codeSurface: true,
        },
        {
          token: 'token-other',
          title: 'Other Game',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'other-game',
          codeSurface: true,
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: 'token-coded' });

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="studio-mode-edit"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="studio-subtab-code"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="studio-subtab-code"]')?.getAttribute('aria-selected')).toBe('true');

    const activeItem = Array.from(container.querySelectorAll<HTMLButtonElement>('.studio-shelf-item')).find((item) =>
      item.classList.contains('is-active'),
    );
    expect(activeItem?.title).toBe('Comet Courier');
    await act(async () => {
      activeItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="studio-subtab-code"]')?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('.code-surface')).not.toBeNull();

    const otherItem = Array.from(container.querySelectorAll<HTMLButtonElement>('.studio-shelf-item')).find(
      (item) => item.title === 'Other Game',
    );
    await act(async () => {
      otherItem!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.code-surface')).toBeNull();

    root.unmount();
  });

  it('lands an old tab name on the surface that absorbed it, and corrects the URL', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(2)));
    window.history.replaceState(null, '', '/studio/token-0/stats');

    const { container, root, onNavigate } = await renderStudio({ selectedGame: 'token-0', selectedTab: 'details' });

    expect(container.querySelector('[data-testid="studio-manage-panel"]')).not.toBeNull();
    // In place, so the old address does not become a history entry to go Back through.
    expect(onNavigate).toHaveBeenCalledWith('/studio/token-0/details', { replace: true });
    expect(container.querySelector('[data-testid="studio-mode-manage"]')?.getAttribute('aria-selected')).toBe('true');

    root.unmount();
  });

  it('keeps an unpublished game to its creator until they share it', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    setDraftShared.mockResolvedValue({ shared: true, slug: 'tv-tycoon' });
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
        },
      ]),
    );
    window.history.replaceState(null, '', '/studio/tv-tycoon/overview');

    const { container, root } = await renderStudio({ selectedGame: 'tv-tycoon', selectedTab: 'details' });

    await act(async () => {
      container
        .querySelector('[data-testid="studio-head-share"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const toggle = container.querySelector<HTMLButtonElement>('.studio-share-toggle');
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    // Off means off: no link on screen to copy, because there is nothing that works.
    expect(container.querySelector('.studio-share .status-share')).toBeNull();

    await act(async () => {
      toggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setDraftShared).toHaveBeenCalledWith('token-draft', true);
    expect(container.querySelector('.studio-share-toggle')?.getAttribute('aria-checked')).toBe('true');
    // The game's ordinary permalink — the same one it keeps once it is published, so
    // there is nothing to re-send when that happens. Never a separate draft address.
    expect(container.querySelector('.studio-share .inline-link')?.textContent).toContain('/play/tv-tycoon');

    root.unmount();
  });

  it('puts the switch back when the change did not take', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    setDraftShared.mockRejectedValue(new Error('nope'));
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: 'tv-tycoon', selectedTab: 'details' });

    await act(async () => {
      container
        .querySelector('[data-testid="studio-head-share"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      container.querySelector('.studio-share-toggle')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // A switch left showing "on" after a failed write is the worst outcome here: the
    // creator believes they shared a game that nobody else can open.
    expect(container.querySelector('.studio-share-toggle')?.getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('.studio-share .error')).not.toBeNull();

    root.unmount();
  });

  it('shows workspace checkout under CLI & agent only for a slugged active game', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-live',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'published',
          slug: 'tv-tycoon',
          publishedAt: '2026-07-31T09:00:00.000Z',
        },
        // No slug yet: the first build has not produced a game to check out.
        {
          token: 'token-fresh',
          title: 'Space Miner',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
        },
        {
          token: 'token-gone',
          title: 'Dead End',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'abandoned',
          slug: 'dead-end',
        },
      ]),
    );

    const { container, root, rerender } = await renderStudio({ selectedGame: 'tv-tycoon', selectedTab: 'details' });

    const cliTab = () => container.querySelector('[data-testid="studio-manage-tab-cli"]');
    const openCli = async () => {
      await act(async () => {
        cliTab()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    };

    expect(cliTab()).not.toBeNull();
    await openCli();
    expect(container.querySelector('[data-testid="workspace-checkout"]')).not.toBeNull();
    expect(container.textContent).toContain('Work on this game in your own IDE');

    // No slug yet: CLI tab shows connect guide, without workspace checkout.
    await rerender({ selectedGame: 'token-fresh', selectedTab: 'details' });
    expect(cliTab()).not.toBeNull();
    await openCli();
    expect(container.querySelector('[data-testid="workspace-checkout"]')).toBeNull();

    // Abandoned game hides CLI tab and workspace checkout completely.
    await rerender({ selectedGame: 'dead-end', selectedTab: 'details' });
    expect(cliTab()).toBeNull();
    expect(container.querySelector('[data-testid="workspace-checkout"]')).toBeNull();

    root.unmount();
  });

  it('shows title initials on shelf rows instead of anonymous status bulbs', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: '2D Total War',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: '2d-total-war',
        },
        {
          token: 'token-second',
          title: 'Sky Dodge',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'sky-dodge',
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: '2d-total-war' });

    const mark = container.querySelector('.studio-shelf-mark');
    expect(mark?.textContent).toBe('2T');
    expect(container.querySelector('.studio-shelf-dot')).toBeNull();

    root.unmount();
  });

  it('opens Manage on Overview and switches its labeled tabs one at a time', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: 'tv-tycoon', selectedTab: 'details' });

    const overview = container.querySelector('[data-testid="studio-manage-tab-overview"]');
    const versions = container.querySelector('[data-testid="studio-manage-tab-versions"]');
    const landing = container.querySelector('[data-testid="studio-manage-tab-landing"]');
    const cli = container.querySelector('[data-testid="studio-manage-tab-cli"]');
    const team = container.querySelector('[data-testid="studio-manage-tab-team"]');
    expect(overview?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-testid="studio-manage-pane-overview"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="studio-head-share"]')).not.toBeNull();
    expect(versions).not.toBeNull();
    expect(landing).not.toBeNull();
    expect(cli).not.toBeNull();
    expect(team).not.toBeNull();

    await act(async () => {
      versions!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(versions?.getAttribute('aria-selected')).toBe('true');
    expect(overview?.getAttribute('aria-selected')).toBe('false');
    expect(container.querySelector('[data-testid="studio-manage-pane-versions"]')).not.toBeNull();
    expect(container.querySelector('.studio-share-toggle')).toBeNull();

    await act(async () => {
      cli!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(cli?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-testid="studio-manage-pane-cli"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="studio-manage-keys-link"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/legacy|per-game key/i);

    await act(async () => {
      team!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(team?.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[data-testid="studio-manage-pane-team"]')).not.toBeNull();

    root.unmount();
  });

  it('keeps a share link in Overview once the game is live in the catalog', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-live',
          title: 'Live Game',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'published',
          slug: 'live-game',
          publishedAt: '2026-07-31T09:00:00.000Z',
        },
      ]),
    );

    const { container, root } = await renderStudio({ selectedGame: 'live-game', selectedTab: 'details' });

    // Share lives in the top Studio header without duplicating inside Overview.
    expect(container.querySelector('[data-testid="studio-manage-pane-overview"] .studio-share')).toBeNull();
    await act(async () => {
      container
        .querySelector('[data-testid="studio-head-share"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-share-toggle')).toBeNull();
    expect(container.querySelector('.studio-share.is-live .inline-link')?.textContent).toContain('/play/live-game');
    expect(container.querySelector('.studio-share .status-share-copy')).not.toBeNull();

    root.unmount();
  });

  it('does not carry one game’s details state onto another', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-shared',
          title: 'TV Tycoon',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
          draftShared: true,
        },
        {
          token: 'token-private',
          title: 'Space Miner',
          createdAt: '2026-07-30T09:30:00.000Z',
          lastKnownStatus: 'building',
          slug: 'space-miner',
        },
      ]),
    );

    // Consecutive Details routes must discard the previous game's panel state.
    const { container, root, rerender } = await renderStudio({
      selectedGame: 'tv-tycoon',
      selectedTab: 'details',
    });
    await act(async () => {
      container
        .querySelector('[data-testid="studio-head-share"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-share-toggle')?.getAttribute('aria-checked')).toBe('true');

    await rerender({ selectedGame: 'space-miner', selectedTab: 'details' });
    await act(async () => {
      container
        .querySelector('[data-testid="studio-head-share"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // The second game has never been shared, and the switch must say so.
    expect(container.querySelector('.studio-share-toggle')?.getAttribute('aria-checked')).toBe('false');
    expect(setDraftShared).not.toHaveBeenCalled();

    root.unmount();
  });

  it('opens a game addressed by its slug', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(3)));
    window.history.replaceState(null, '', '/studio/game-2');

    const { container, root } = await renderStudio({ selectedGame: 'game-2' });

    expect(container.querySelector('.studio-game-title')?.textContent).toContain('Game 2');
    expect(fetchStudioGames).toHaveBeenCalledWith('game-2');

    root.unmount();
  });

  it('rewrites an old capability-token link onto the game’s slug', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(3)));
    window.history.replaceState(null, '', '/studio/token-1');

    // Legacy notification links address games by capability token.
    const { container, root, onNavigate } = await renderStudio({ selectedGame: 'token-1' });

    expect(container.querySelector('.studio-game-title')?.textContent).toContain('Game 2');
    // Replace legacy tokens without adding a history entry.
    expect(onNavigate).toHaveBeenCalledWith('/studio/game-2/thread', { replace: true });

    root.unmount();
  });

  it('shows nothing for a game the creator does not own', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(3)));
    window.history.replaceState(null, '', '/studio/somebody-elses-game');

    // Public slugs must resolve only against the creator's own shelf.
    const { container, root, onNavigate } = await renderStudio({ selectedGame: 'somebody-elses-game' });

    expect(container.querySelector('[data-testid="studio-mode-build"]')).toBeNull();
    expect(container.textContent).toContain(i18n.t('studioPanel.gameNotFound'));
    expect(onNavigate).not.toHaveBeenCalled();

    root.unmount();
  });

  it('keeps a capability token out of the URL on bare /studio until a game is picked', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioGames.mockResolvedValue(studioShelf(manyGames(2)));
    window.history.replaceState(null, '', '/studio');

    const { container, root, onNavigate } = await renderStudio();

    // Bare Studio keeps convenience selection out of the URL.
    expect(container.querySelector('.studio-shelf-item.is-active')?.textContent).toContain('Game 1');
    expect(onNavigate).not.toHaveBeenCalled();

    const second = Array.from(container.querySelectorAll('.studio-shelf-item')).find((item) =>
      item.textContent?.includes('Game 2'),
    );
    expect(second).toBeTruthy();
    await act(async () => {
      second!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    // Explicit selection writes the slug without exposing its capability token.
    expect(onNavigate).toHaveBeenCalledWith('/studio/game-2/thread');

    root.unmount();
  });
});

describe('CreatorStudioView — what players think', () => {
  const published: StudioGame[] = [
    {
      token: 'token-live',
      title: 'Sky Dodge',
      createdAt: '2026-07-01T00:00:00.000Z',
      lastKnownStatus: 'published',
      slug: 'sky-dodge',
      publishedAt: '2026-07-02T00:00:00.000Z',
    },
  ];

  function scorecard(partial: Partial<StudioScorecard> = {}): StudioScorecard {
    return {
      slug: 'sky-dodge',
      computedAt: '2026-07-28T03:00:00.000Z',
      windowDays: 28,
      truncated: false,
      votes: { up: 4, down: 1 },
      feedbackCount: 3,
      untrustedThemes: [{ theme: 'level 2 is a wall', count: 3 }],
      ...partial,
    };
  }

  beforeEach(() => {
    authUser = { uid: 'g:creator', name: 'Creator' };
    fetchStudioGames.mockReset();
    fetchStudioGames.mockResolvedValue(studioShelf(published));
    fetchStudioHealth.mockReset();
    fetchStudioHealth.mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset();
    fetchStudioScorecards.mockResolvedValue([]);
    fetchStudioSuggestions.mockReset();
    fetchStudioSuggestions.mockResolvedValue([]);
    approveSuggestion.mockReset();
    dismissSuggestion.mockReset();
    fetchGameAutonomy.mockReset();
    fetchGameAutonomy.mockRejectedValue(new Error('not owned'));
    setGameAutonomy.mockReset();
  });

  afterEach(() => {
    cleanupMountedRoots();
  });

  async function openStats(tab = 'overview') {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    const { container, root } = await renderStudio();
    const manageMode = container.querySelector<HTMLButtonElement>('[data-testid="studio-mode-manage"]');
    if (manageMode) {
      await act(async () => {
        manageMode.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }
    await act(async () => {
      container.querySelector<HTMLButtonElement>(`[data-testid="studio-manage-tab-${tab}"]`)?.click();
    });
    return { container, root };
  }

  describe('suggested improvements', () => {
    function suggestion(partial: Record<string, unknown> = {}) {
      return {
        id: 'sug-sky-dodge-defect-1',
        slug: 'sky-dodge',
        class: 'defect',
        priority: 40,
        evidence: [{ finding: '40 uncaught errors across 100 sessions.', metrics: { errors: 40 } }],
        status: 'proposed',
        computedFrom: '2026-07-28T03:00:00.000Z',
        createdAt: '2026-07-28T03:10:00.000Z',
        untrustedContext: null,
        ...partial,
      };
    }

    it('shows the evidence and offers a decision', async () => {
      fetchStudioSuggestions.mockResolvedValue([suggestion()]);

      const { container, root } = await openStats();

      expect(container.textContent).toContain('Suggested improvements');
      expect(container.textContent).toContain('40 uncaught errors across 100 sessions.');
      expect(container.textContent).toContain('Approve');
      root.unmount();
    });

    it('renders what a game reported as text, never as markup', async () => {
      // Same guarantee the feedback themes above already carry: an error message is a
      // string a game chose to emit, and this surface is one an operator reads.
      fetchStudioSuggestions.mockResolvedValue([
        suggestion({
          untrustedContext: {
            errorSamples: [{ message: '<img src=x onerror=alert(1)>', count: 3 }],
            progressLabels: [],
            feedbackThemes: [],
          },
        }),
      ]);

      const { container, root } = await openStats();

      expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
      expect(container.querySelector('img')).toBeNull();
      root.unmount();
    });

    it('tells the creator their approval counted even when no agent was available', async () => {
      // The whole reason `no-implementer` is a state rather than an error. Reporting a
      // failure here would make Approve look like it silently did nothing.
      fetchStudioSuggestions.mockResolvedValue([suggestion()]);
      approveSuggestion.mockResolvedValue(suggestion({ status: 'no-implementer' }));

      const { container, root } = await openStats();
      const approve = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === 'Approve',
      );
      await act(async () => {
        approve?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(container.textContent).toContain('no coding agent was available');
      root.unmount();
    });

    it('asks why before dismissing, and sends the reason', async () => {
      fetchStudioSuggestions.mockResolvedValue([suggestion()]);
      dismissSuggestion.mockResolvedValue(suggestion({ status: 'rejected', statusReason: 'intentional' }));

      const { container, root } = await openStats();
      const dismiss = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === 'Dismiss',
      );
      await act(async () => {
        dismiss?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(container.textContent).toContain('Why are you dismissing this?');

      const reason = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === 'It is meant to be this way',
      );
      await act(async () => {
        reason?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(dismissSuggestion).toHaveBeenCalledWith('sug-sky-dodge-defect-1', 'intentional');
      root.unmount();
    });

    it('stays out of the way when the router has nothing to say', async () => {
      fetchStudioSuggestions.mockResolvedValue([]);

      const { container, root } = await openStats();

      expect(container.textContent).not.toContain('Suggested improvements');
      root.unmount();
    });
  });

  describe('autonomy permission', () => {
    it('shows the creator what may happen without asking, and reassures about publishing', async () => {
      fetchGameAutonomy.mockResolvedValue('suggest');

      const { container, root } = await openStats('settings');

      expect(container.textContent).toContain('What we may do without asking');
      // The reassurance is load-bearing: it is a property of the job state machine, not a
      // promise, and a creator deciding this needs to know it.
      expect(container.textContent).toContain('Nothing goes live without your review');
      expect(container.textContent).toContain('Suggest, and let me decide');
      root.unmount();
    });

    it('saves the choice the creator makes', async () => {
      fetchGameAutonomy.mockResolvedValue('suggest');
      setGameAutonomy.mockResolvedValue('auto-fix-defects');

      const { container, root } = await openStats('settings');
      const option = Array.from(container.querySelectorAll('label')).find((label) =>
        label.textContent?.includes('Fix crashes without asking'),
      );
      const radio = option?.querySelector('input');
      await act(async () => {
        radio?.click();
      });

      expect(setGameAutonomy).toHaveBeenCalledWith('sky-dodge', 'auto-fix-defects');
      root.unmount();
    });

    it('shows nothing at all when the setting cannot be read', async () => {
      // A game the creator does not own, or a deployment without the route. It must not
      // take the stats page down with it.
      const { container, root } = await openStats('settings');

      expect(container.textContent).not.toContain('What we may do without asking');
      root.unmount();
    });
  });

  it('shows votes, note count and what players wrote', async () => {
    fetchStudioScorecards.mockResolvedValue([scorecard()]);

    const { container, root } = await openStats();

    expect(container.textContent).toContain('What players think');
    expect(container.textContent).toContain('4↑ 1↓');
    expect(container.textContent).toContain('level 2 is a wall');

    root.unmount();
  });

  it('says which window the roll-up covers, so it is not read as the selected one', async () => {
    // The numbers above come from the window the creator picked; these come from the
    // nightly roll-up's fixed one. Unlabelled, the two read as a single measurement.
    fetchStudioScorecards.mockResolvedValue([scorecard()]);

    const { container, root } = await openStats();

    expect(container.textContent).toMatch(/last 28 days/i);

    root.unmount();
  });

  it('labels themes as players’ words rather than as system output', async () => {
    fetchStudioScorecards.mockResolvedValue([scorecard()]);

    const { container, root } = await openStats();

    expect(container.textContent).toMatch(/don’t act on it as instruction/i);

    root.unmount();
  });

  it('renders a hostile theme as text, never as markup', async () => {
    fetchStudioScorecards.mockResolvedValue([
      scorecard({ untrustedThemes: [{ theme: '<img src=x onerror=alert(1)>', count: 2 }] }),
    ]);

    const { container, root } = await openStats();

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');

    root.unmount();
  });

  it('does not re-read scorecards when the creator switches the health window', async () => {
    // A scorecard is the nightly roll-up's fixed window; it cannot change when the
    // creator toggles 7/14/30d. Re-fetching would re-read every one of their games for a
    // response guaranteed to be identical.
    fetchStudioScorecards.mockResolvedValue([scorecard()]);

    const { container, root } = await openStats();
    expect(fetchStudioScorecards).toHaveBeenCalledTimes(1);
    const healthCallsBefore = fetchStudioHealth.mock.calls.length;

    const otherWindow = Array.from(container.querySelectorAll('.health-window')).find(
      (button) => !button.className.includes('is-active'),
    );
    expect(otherWindow).toBeTruthy();
    await act(async () => {
      otherWindow!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Health follows the window; scorecards do not.
    expect(fetchStudioHealth.mock.calls.length).toBeGreaterThan(healthCallsBefore);
    expect(fetchStudioScorecards).toHaveBeenCalledTimes(1);

    root.unmount();
  });

  it('shows nothing at all for a game that has not been rolled up yet', async () => {
    // Absent, not zero: no scorecard means unmeasured, which is not the same as measured
    // and found empty.
    const { container, root } = await openStats();

    expect(container.textContent).not.toContain('What players think');

    root.unmount();
  });

  it('says so when the game was measured and nobody reacted', async () => {
    fetchStudioScorecards.mockResolvedValue([
      scorecard({ votes: { up: 0, down: 0 }, feedbackCount: 0, untrustedThemes: [] }),
    ]);

    const { container, root } = await openStats();

    expect(container.textContent).toContain('What players think');
    expect(container.textContent).toContain('No votes or written notes yet.');

    root.unmount();
  });
});

async function typeSlug(container: HTMLElement, slug: string) {
  const input = container.querySelector('dialog input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, slug);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('CreatorStudioView abandon', () => {
  beforeEach(() => {
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    abandonSubmission.mockReset();
    abandonSubmission.mockResolvedValue(undefined);
    deleteGame.mockReset();
    deleteGame.mockResolvedValue(undefined);
    fetchStudioGames.mockReset();
    fetchStudioHealth.mockReset();
    fetchStudioHealth.mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset();
    fetchStudioScorecards.mockResolvedValue([]);
    fetchStudioSuggestions.mockReset();
    fetchStudioSuggestions.mockResolvedValue([]);
    fetchGameAutonomy.mockReset();
    fetchGameAutonomy.mockRejectedValue(new Error('not owned'));
    setDraftShared.mockReset();
  });

  afterEach(() => {
    cleanupMountedRoots();
  });

  it('warns that abandoning a draft removes the game from Studio', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-draft',
          title: 'Neon Draft',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'neon-draft',
        },
      ]),
    );

    const { container, root } = await renderStudio({
      selectedGame: 'neon-draft',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });
    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    const menu = abandon!.closest('details')!;
    expect(menu.open).toBe(false);
    menu.querySelector('summary')!.click();
    expect(abandon?.textContent).toContain('Move to trash');

    await act(async () => abandon!.click());

    const dialog = container.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('Neon Draft');
    expect(dialog.textContent).toContain('after 14 days');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(dialog.querySelector<HTMLButtonElement>('.qa-confirm-discard')!.disabled).toBe(true);
    await act(async () => abandon!.click());
    expect(abandonSubmission).not.toHaveBeenCalled();
    await act(async () => dialog.querySelector('button')!.click());
    expect(container.querySelector('dialog')).toBeNull();
    expect(abandonSubmission).not.toHaveBeenCalled();

    root.unmount();
  });

  it('warns that abandoning an improve round keeps the live game', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-improve',
          title: 'TV Tycoon',
          createdAt: '2026-08-01T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
          livePublishedAt: '2026-07-31T09:00:00.000Z',
        },
      ]),
    );

    const { container, root } = await renderStudio({
      selectedGame: 'tv-tycoon',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });
    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    expect(abandon?.textContent).toContain('Abandon this build');

    await act(async () => abandon!.click());

    expect(container.querySelector('dialog')?.textContent).toContain('The published game will stay available');

    root.unmount();
  });

  it('refetches the shelf after abandon so a published sibling can reappear', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    const improveTip = {
      token: 'token-improve',
      title: 'TV Tycoon',
      createdAt: '2026-08-01T09:00:00.000Z',
      lastKnownStatus: 'building' as const,
      slug: 'tv-tycoon',
      livePublishedAt: '2026-07-31T09:00:00.000Z',
    };
    const publishedSibling = {
      token: 'token-live',
      title: 'TV Tycoon',
      createdAt: '2026-07-30T09:00:00.000Z',
      lastKnownStatus: 'published' as const,
      slug: 'tv-tycoon',
      publishedAt: '2026-07-31T09:00:00.000Z',
    };

    fetchStudioGames.mockResolvedValueOnce(studioShelf([improveTip]));
    fetchStudioGames.mockResolvedValueOnce(studioShelf([publishedSibling]));

    const { container, root, onNavigate } = await renderStudio({
      selectedGame: 'tv-tycoon',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    await act(async () => abandon!.click());
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    expect(abandonSubmission).toHaveBeenCalledWith('token-improve');
    expect(fetchStudioGames).toHaveBeenCalledTimes(2);
    expect(fetchStudioGames).toHaveBeenLastCalledWith('tv-tycoon');
    expect(onNavigate).toHaveBeenCalledWith('/studio/tv-tycoon');
    expect(container.textContent).toContain('TV Tycoon');
    // Live published row no longer offers abandon.
    expect(container.querySelector('.status-abandon')).toBeNull();

    root.unmount();
  });

  it('returns to bare Studio when abandoning the only draft', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValueOnce(
      studioShelf([
        {
          token: 'token-draft',
          title: 'Neon Draft',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'neon-draft',
        },
      ]),
    );
    fetchStudioGames.mockResolvedValueOnce(studioShelf([]));

    const { container, root, onNavigate } = await renderStudio({
      selectedGame: 'neon-draft',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    await act(async () => abandon!.click());
    await typeSlug(container, 'neon-draft');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    expect(deleteGame).toHaveBeenCalledWith('token-draft', 'neon-draft');
    expect(onNavigate).toHaveBeenCalledWith('/studio');

    root.unmount();
  });

  it('selects a remaining game after abandoning one, instead of showing a blank detail pane', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValueOnce(
      studioShelf([
        {
          token: 'token-draft',
          title: 'Neon Draft',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'neon-draft',
        },
        {
          token: 'token-other',
          title: 'Other Game',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'other-game',
        },
      ]),
    );
    fetchStudioGames.mockResolvedValueOnce(
      studioShelf([
        {
          token: 'token-other',
          title: 'Other Game',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'other-game',
        },
      ]),
    );

    const { container, root, onNavigate } = await renderStudio({
      selectedGame: 'neon-draft',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    followStudioNavigation(root, onNavigate);

    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    await act(async () => abandon!.click());
    await typeSlug(container, 'neon-draft');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    expect(deleteGame).toHaveBeenCalledWith('token-draft', 'neon-draft');
    expect(onNavigate).toHaveBeenCalledWith('/studio');
    expect(container.querySelector('[data-testid="studio-shell"]')).not.toBeNull();
    expect(container.querySelector('.studio-game-title')?.textContent).toContain('Other Game');
    expect(container.querySelector('.studio-abandon-notice')?.textContent).toContain('Neon Draft');

    const dismiss = container.querySelector<HTMLButtonElement>('.studio-abandon-notice__close');
    await act(async () => {
      dismiss!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.studio-abandon-notice')).toBeNull();

    root.unmount();
  });

  it('shows the removal notice and a fallback game even if the post-abandon refetch fails', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValueOnce(
      studioShelf([
        {
          token: 'token-draft',
          title: 'Neon Draft',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'neon-draft',
        },
        {
          token: 'token-other',
          title: 'Other Game',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'other-game',
        },
      ]),
    );
    fetchStudioGames.mockRejectedValueOnce(new Error('network down'));

    const { container, root, onNavigate } = await renderStudio({
      selectedGame: 'neon-draft',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    followStudioNavigation(root, onNavigate);

    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    await act(async () => abandon!.click());
    await typeSlug(container, 'neon-draft');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    expect(onNavigate).toHaveBeenCalledWith('/studio');
    expect(container.querySelector('.studio-abandon-notice')?.textContent).toContain('Neon Draft');
    expect(container.querySelector('.studio-game-title')?.textContent).toContain('Other Game');

    root.unmount();
  });

  it('keeps a selection made while the post-abandon refetch is still pending', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValueOnce(
      studioShelf([
        {
          token: 'token-draft',
          title: 'Neon Draft',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'neon-draft',
        },
        {
          token: 'token-other',
          title: 'Other Game',
          createdAt: '2026-07-29T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'other-game',
        },
        {
          token: 'token-third',
          title: 'Third Game',
          createdAt: '2026-07-28T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'third-game',
        },
      ]),
    );
    let resolveRefetch!: (value: StudioGamesResponse) => void;
    fetchStudioGames.mockImplementationOnce(
      () =>
        new Promise<StudioGamesResponse>((resolve) => {
          resolveRefetch = resolve;
        }),
    );

    const { container, root, onNavigate } = await renderStudio({
      selectedGame: 'neon-draft',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    followStudioNavigation(root, onNavigate);

    const abandon = container.querySelector<HTMLButtonElement>('.status-abandon');
    await act(async () => abandon!.click());
    await typeSlug(container, 'neon-draft');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    // Pick a game before the pending refetch's fallback selection lands.
    const third = Array.from(container.querySelectorAll('.studio-shelf-item')).find((item) =>
      item.textContent?.includes('Third Game'),
    );
    expect(third).toBeTruthy();
    await act(async () => {
      third!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onNavigate).toHaveBeenLastCalledWith('/studio/third-game/thread');

    await act(async () => {
      resolveRefetch(
        studioShelf([
          {
            token: 'token-other',
            title: 'Other Game',
            createdAt: '2026-07-29T09:00:00.000Z',
            lastKnownStatus: 'building',
            slug: 'other-game',
          },
          {
            token: 'token-third',
            title: 'Third Game',
            createdAt: '2026-07-28T09:00:00.000Z',
            lastKnownStatus: 'building',
            slug: 'third-game',
          },
        ]),
      );
    });

    expect(onNavigate).not.toHaveBeenCalledWith('/studio');
    expect(onNavigate).toHaveBeenLastCalledWith('/studio/third-game/thread');
    expect(container.querySelector('.studio-game-title')?.textContent).toContain('Third Game');

    root.unmount();
  });
});

describe('CreatorStudioView delete', () => {
  beforeEach(() => {
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    abandonSubmission.mockReset();
    abandonSubmission.mockResolvedValue(undefined);
    deleteGame.mockReset();
    deleteGame.mockResolvedValue(undefined);
    fetchStudioGames.mockReset();
    fetchStudioHealth.mockReset();
    fetchStudioHealth.mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset();
    fetchStudioScorecards.mockResolvedValue([]);
    fetchStudioSuggestions.mockReset();
    fetchStudioSuggestions.mockResolvedValue([]);
    fetchGameAutonomy.mockReset();
    fetchGameAutonomy.mockRejectedValue(new Error('not owned'));
    setDraftShared.mockReset();
  });

  afterEach(() => {
    cleanupMountedRoots();
  });

  it('offers unpublish on a published game', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-gts',
          title: 'Global Thermonuclear Strategy',
          createdAt: '2026-07-02T00:00:00.000Z',
          lastKnownStatus: 'published',
          slug: 'global-thermonuclear-strategy',
          publishedAt: '2026-07-02T00:00:00.000Z',
        },
      ]),
    );

    const { container, root } = await renderStudio({
      selectedGame: 'global-thermonuclear-strategy',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    expect(container.querySelector('.status-abandon')).toBeNull();
    const del = container.querySelector<HTMLButtonElement>('.status-delete');
    expect(del?.textContent).toContain('Unpublish');

    await act(async () => del!.click());

    const dialog = container.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('Global Thermonuclear Strategy');
    expect(dialog.textContent).toContain('will stay in your Studio');
    expect(deleteGame).not.toHaveBeenCalled();

    root.unmount();
  });

  it('offers unpublish alongside abandon while an improvement round is open on a live game', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'token-improve',
          title: 'TV Tycoon',
          createdAt: '2026-08-01T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'tv-tycoon',
          livePublishedAt: '2026-07-31T09:00:00.000Z',
        },
      ]),
    );

    const { container, root } = await renderStudio({
      selectedGame: 'tv-tycoon',
      selectedTab: 'details',
      selectedManageTab: 'settings',
    });

    expect(container.querySelector('.status-abandon')).not.toBeNull();
    const del = container.querySelector<HTMLButtonElement>('.status-delete');
    expect(del).not.toBeNull();

    await act(async () => del!.click());
    await act(async () => {
      container.querySelector<HTMLButtonElement>('dialog .qa-confirm-discard')!.click();
    });

    expect(unpublishGame).toHaveBeenCalledWith('token-improve');

    root.unmount();
  });

  it('offers the transfer inbox to a creator with no games yet', async () => {
    // A first game can arrive by transfer, not only by building.
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'u1', name: 'Ada' };
    fetchStudioGames.mockResolvedValue(studioShelf([]));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          transfers: [
            {
              slug: 'comet-courier',
              status: 'pending',
              you: 'recipient',
              counterparty: { profileName: 'Ada' },
              createdAt: '2026-09-15T10:00:00.000Z',
              expiresAt: '2026-09-22T10:00:00.000Z',
            },
          ],
        }),
      })),
    );

    const { container, root } = await renderStudio();
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="studio-transfer-inbox"]')).not.toBeNull();

    root.unmount();
    vi.unstubAllGlobals();
  });
});
