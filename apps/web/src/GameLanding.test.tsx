// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { CatalogEntry } from './catalog.js';
import i18n from './i18n/index.js';
import type { GamePage as GamePageData } from './gamePageApi.js';
import type { PlayVia } from './visitTelemetry.js';

const fetchGamePage = vi.fn();
let authUser: { uid: string; handle?: string } | null = null;
let privateBeta = false;
let publicPlaySlugs: string[] = [];

vi.mock('./gamePageApi.js', () => ({
  fetchGamePage: (...args: unknown[]) => fetchGamePage(...args),
}));

vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({ user: authUser, privateBeta, publicPlaySlugs, refreshUser: vi.fn(), logout: vi.fn() }),
}));

vi.mock('./VoteWidget.js', () => ({
  VoteWidget: () => createElement('div', { 'data-testid': 'votes' }),
}));

vi.mock('./AuthModal.js', () => ({
  AuthModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? createElement('div', { 'data-testid': 'auth-modal' }) : null,
}));

import { GamePage } from './GamePage.js';

function pageData(overrides: Partial<GamePageData> = {}): GamePageData {
  return {
    entry: {
      slug: 'neon-courier',
      title: 'Neon Courier',
      genre: 'arcade',
      controls: 'Arrows move, Space fires',
      status: 'published',
      media: {
        screenshots: [
          { name: 'opening', file: 'opening.png' },
          { name: 'battle', file: 'battle.png' },
        ],
        video: null,
      },
      multiplayer: null,
      saves: null,
      world: null,
      sensing: null,
      editor: 'content',
      orientation: 'any',
      touch: null,
      submittedBy: 'nightshift',
      creatorHandle: 'nightshift',
    },
    creator: {
      handle: 'nightshift',
      profileName: 'Nocna Zmiana',
      bio: '',
      avatarUrl: null,
      profileCreatedAt: '2026-07-01T00:00:00.000Z',
    },
    platformAuthored: false,
    description: 'Deliver packages before the last neon goes out.',
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root | null = null;
let playAction: Mock<(game: CatalogEntry, via?: PlayVia) => void>;

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  authUser = null;
  privateBeta = false;
  publicPlaySlugs = [];
  fetchGamePage.mockReset();
  fetchGamePage.mockResolvedValue(pageData());
  playAction = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container.remove();
  window.history.pushState(null, '', window.location.pathname);
});

async function renderPage(props: Partial<Parameters<typeof GamePage>[0]> = {}) {
  root = createRoot(container);
  await act(async () => {
    root!.render(
      createElement(GamePage, {
        handle: 'nightshift',
        slug: 'neon-courier',
        onNavigate: vi.fn(),
        onPlay: playAction,
        ...props,
      }),
    );
  });
  await act(async () => {
    await fetchGamePage.mock.results[0]?.value.catch(() => {});
    await Promise.resolve();
  });
}

const LANDING_VERSION = 'c'.repeat(64);

function landingFrame(): HTMLIFrameElement | null {
  return container.querySelector<HTMLIFrameElement>('iframe.game-landing-frame');
}

async function post(data: unknown, source: MessageEventSource | null) {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, origin: 'null', source }));
  });
}

async function renderLanding() {
  fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
  await renderPage();
  const frame = landingFrame()!;
  await act(async () => {
    frame.dispatchEvent(new Event('load'));
  });
  return frame;
}

const ready = { source: 'gamedev-landing', type: 'ready' };

describe('GamePage with a custom landing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the default page until its own landing says ready', async () => {
    const frame = await renderLanding();
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('src')).toBe(`/api/games/neon-courier/landing?v=${LANDING_VERSION}&lang=en`);
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();
    expect(container.querySelector('.game-page-preview')).not.toBeNull();

    await post(ready, window);
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();

    await post(ready, frame.contentWindow);
    expect(container.querySelector('.game-landing--pending')).toBeNull();
    expect(container.querySelector('.game-landing')).not.toBeNull();
    expect(container.querySelector('.game-page-preview')).toBeNull();
  });

  it('falls back to the default page when the landing never gets ready', async () => {
    vi.useFakeTimers();
    await renderLanding();
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(landingFrame()).toBeNull();
    expect(container.querySelector('.game-page-preview')).not.toBeNull();
  });

  it('gives up without a load too', async () => {
    vi.useFakeTimers();
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage();
    await act(async () => {
      vi.advanceTimersByTime(8_000);
    });
    expect(landingFrame()).toBeNull();
  });

  it('loads a fresh document, which must say ready again, on a language change', async () => {
    const frame = await renderLanding();
    await post(ready, frame.contentWindow);
    await act(async () => {
      await i18n.changeLanguage('pl');
    });
    const next = landingFrame()!;
    expect(next).not.toBe(frame);
    expect(next.getAttribute('src')).toContain('&lang=pl');
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();
    await act(async () => {
      next.dispatchEvent(new Event('load'));
    });
    await post(ready, next.contentWindow);
    expect(container.querySelector('.game-landing--pending')).toBeNull();
  });

  it('plays only on a message from its own frame', async () => {
    const frame = await renderLanding();
    await post(ready, frame.contentWindow);

    await post({ source: 'gamedev-landing', type: 'play' }, window);
    expect(playAction).not.toHaveBeenCalled();

    await post({ source: 'gamedev-landing', type: 'play' }, frame.contentWindow);
    expect(playAction).toHaveBeenCalledTimes(1);

    // Once the landing navigates itself, whatever it loaded is no longer trusted.
    await act(async () => {
      frame.dispatchEvent(new Event('load'));
    });
    await post({ source: 'gamedev-landing', type: 'play' }, frame.contentWindow);
    expect(playAction).toHaveBeenCalledTimes(1);
  });

  it('opens store pages in a new tab, and nothing else', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const frame = await renderLanding();
    await post(ready, frame.contentWindow);

    await post({ source: 'gamedev-landing', type: 'open', url: 'https://evil.example/' }, frame.contentWindow);
    expect(open).not.toHaveBeenCalled();
    const store = 'https://apps.apple.com/app/id6848534387';
    await post({ source: 'gamedev-landing', type: 'open', url: store }, frame.contentWindow);
    expect(open).toHaveBeenCalledWith(store, '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('keeps the default page one click away', async () => {
    const frame = await renderLanding();
    await post(ready, frame.contentWindow);

    const details = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Game details'),
    );
    await act(async () => {
      details!.click();
    });
    expect(landingFrame()).toBeNull();
    expect(container.querySelector('.game-page-preview')).not.toBeNull();
    expect(window.location.search).toBe('?view=details');
  });

  it('keeps the details view when the handle is corrected', async () => {
    window.history.replaceState(null, '', '/somebody_else/neon-courier?view=details#shots');
    const onCanonicalPath = vi.fn();
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage({ handle: 'somebody_else', onCanonicalPath });
    expect(onCanonicalPath).toHaveBeenCalledWith('/nightshift/neon-courier?view=details#shots');
    expect(landingFrame()).toBeNull();
  });
});
