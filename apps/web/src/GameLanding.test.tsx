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

describe('GamePage with a custom landing', () => {
  it('shows the landing sandboxed in place of the default page', async () => {
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage();

    const frame = container.querySelector<HTMLIFrameElement>('iframe.game-landing-frame');
    expect(frame).not.toBeNull();
    expect(frame!.getAttribute('sandbox')).toBe('allow-scripts allow-popups allow-popups-to-escape-sandbox');
    expect(frame!.getAttribute('src')).toBe(`/api/games/neon-courier/landing?v=${LANDING_VERSION}&lang=en`);
    expect(container.querySelector('.game-page-preview')).toBeNull();
  });

  it('plays only on a message from its own frame', async () => {
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage();
    const frame = container.querySelector<HTMLIFrameElement>('iframe.game-landing-frame')!;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'gamedev-landing', type: 'play' },
          origin: 'null',
          source: window,
        }),
      );
    });
    expect(playAction).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'gamedev-landing', type: 'play' },
          origin: 'null',
          source: frame.contentWindow,
        }),
      );
    });
    expect(playAction).toHaveBeenCalledTimes(1);

    // Once the landing navigates itself, whatever it loaded is no longer trusted.
    await act(async () => {
      frame.dispatchEvent(new Event('load'));
      frame.dispatchEvent(new Event('load'));
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { source: 'gamedev-landing', type: 'play' },
          origin: 'null',
          source: frame.contentWindow,
        }),
      );
    });
    expect(playAction).toHaveBeenCalledTimes(1);
  });

  it('keeps the default page one click away', async () => {
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage();

    const details = [...container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Game details'),
    );
    await act(async () => {
      details!.click();
    });
    expect(container.querySelector('iframe.game-landing-frame')).toBeNull();
    expect(container.querySelector('.game-page-preview')).not.toBeNull();
    expect(window.location.search).toBe('?view=details');
  });
});
