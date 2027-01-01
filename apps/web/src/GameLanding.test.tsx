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
      <GamePage handle="nightshift" slug="neon-courier" onNavigate={vi.fn()} onPlay={playAction} {...props} />,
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

function frameNonce(frame: HTMLIFrameElement): string {
  return /#gdpl-landing=([A-Za-z0-9_-]+)$/.exec(frame.getAttribute('src') ?? '')![1]!;
}

async function post(data: unknown, source: MessageEventSource | null, ports: MessagePort[] = []) {
  await act(async () => {
    const event = new MessageEvent('message', { data, origin: 'null', source });
    Object.defineProperty(event, 'ports', { value: ports });
    window.dispatchEvent(event);
  });
}

// Mimics the landing bootstrap: one port offered with the nonce.
async function connect(frame: HTMLIFrameElement, nonce = frameNonce(frame)) {
  const channel = new MessageChannel();
  await post({ source: 'gamedev-landing', type: 'port', nonce }, frame.contentWindow, [channel.port2]);
  const send = async (type: string, extra: Record<string, unknown> = {}) => {
    await act(async () => {
      channel.port1.postMessage({ source: 'gamedev-landing', type, ...extra });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  return { send, port: channel.port1 };
}

async function renderLanding(props: Parameters<typeof renderPage>[0] = {}, product?: string) {
  const links = product ? { storeUrls: { appStore: product } } : {};
  fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION, ...links } }));
  await renderPage(props);
  const frame = landingFrame()!;
  await act(async () => frame.dispatchEvent(new Event('load')));
  return frame;
}

describe('GamePage with a custom landing', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows only the app loader while checking whether the game has a landing', async () => {
    fetchGamePage.mockReturnValueOnce(new Promise(() => {}));
    root = createRoot(container);
    await act(async () => {
      root!.render(<GamePage handle="games" slug="neon-courier" onNavigate={vi.fn()} />);
    });
    expect(container.querySelector('.app-loading-screen')).not.toBeNull();
    expect(container.querySelector('.game-page, .game-page-state, .app-loading-screen__logo')).toBeNull();
    expect(container.querySelector('.game-page-loading')).not.toBeNull();
  });

  it('uses the game icon only while its landing is visible', async () => {
    const original = document.createElement('link');
    original.rel = 'icon';
    original.href = '/icons/icon-192.png';
    document.head.append(original);
    const favicon = 'e'.repeat(64);
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION, favicon } }));
    await renderPage();
    const frame = landingFrame()!;
    await act(async () => {
      frame.dispatchEvent(new Event('load'));
    });
    expect(document.head.querySelector('link[rel="icon"]')).toBe(original);
    const landing = await connect(frame);
    await landing.send('ready');
    expect(document.activeElement).toBe(frame);
    const icons = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    expect(icons).toHaveLength(1);
    expect(icons[0]?.href).toContain('/api/games/neon-courier/landing/favicon.png?v=' + favicon);
    act(() => {
      root?.unmount();
    });
    root = null;
    expect(document.head.querySelector('link[rel="icon"]')).toBe(original);
    original.remove();
    landing.port.close();
  });

  it('waits for the frame without flashing the default page', async () => {
    const frame = await renderLanding();
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('src')).toMatch(
      new RegExp(`^/api/games/neon-courier/landing\\?v=${LANDING_VERSION}&lang=en#gdpl-landing=[A-Za-z0-9_-]{24}$`),
    );
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();
    expect(container.querySelector('.app-loading-screen')).not.toBeNull();
    expect(container.querySelector('.game-page')).toBeNull();

    expect(container.querySelector('.app-loading-screen__logo, .app-loading-screen__mascot')).toBeNull();
    // Plain window messages never count, even from the frame.
    await post({ source: 'gamedev-landing', type: 'ready' }, frame.contentWindow);
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();

    const landing = await connect(frame);
    await landing.send('ready');
    expect(container.querySelector('.game-landing--pending')).toBeNull();
    expect(container.querySelector('.app-loading-screen, .game-page')).toBeNull();
    expect(landingFrame()).toBe(frame);
    landing.port.close();
  });

  it('binds the channel to this load: a wrong nonce or another window gets no port', async () => {
    const frame = await renderLanding();
    const wrong = await connect(frame, 'x'.repeat(24));
    await wrong.send('ready');
    const stranger = new MessageChannel();
    await post({ source: 'gamedev-landing', type: 'port', nonce: frameNonce(frame) }, window, [stranger.port2]);
    stranger.port1.postMessage({ source: 'gamedev-landing', type: 'ready' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();
    wrong.port.close();
    stranger.port1.close();
  });

  it('tells the landing when a game opens over it and when it closes', async () => {
    const landing = await connect(await renderLanding());
    const covers: unknown[] = [];
    landing.port.onmessage = ({ data }) => data.type === 'cover' && covers.push(data.on);
    await landing.send('ready');
    for (const landingCovered of [true, true, false]) {
      await act(async () => {
        root!.render(
          <GamePage
            handle="nightshift"
            slug="neon-courier"
            onNavigate={vi.fn()}
            onPlay={playAction}
            landingCovered={landingCovered}
          />,
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    expect(covers).toEqual([true, false]);
    landing.port.close();
  });

  it('keeps the system trigger until a ready frame offers one and takes it back on failure', async () => {
    const frame = await renderLanding();
    const landing = await connect(frame);
    const button = () => container.querySelector('.game-landing-menu button');
    const panel = () => container.querySelector('.game-landing-menu.is-open');
    await landing.send('menu-trigger', { visible: true });
    const replies: unknown[] = [];
    landing.port.onmessage = ({ data }) => replies.push(data);
    await landing.send('ready');
    await landing.send('menu');
    expect(replies).toContainEqual({ type: 'menu-init', taps: true });
    expect(button()).not.toBeNull();
    expect(panel()).toBeNull();

    await landing.send('menu-trigger', { visible: true });
    expect(button()).toBeNull();
    await post({ source: 'gamedev-landing', type: 'menu' }, frame.contentWindow);
    expect(panel()).toBeNull();
    await landing.send('menu');
    expect(panel()?.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
    expect(document.activeElement).toBe(panel()?.querySelector('.game-landing-home'));
    expect(panel()?.querySelector('.game-landing-legal')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await landing.send('menu-trigger', { visible: false });
    expect(replies).toContainEqual({ type: 'menu-state', open: false, focus: true });
    expect(panel()).toBeNull();
    expect(button()).not.toBeNull();

    await landing.send('menu-trigger', { visible: true });
    await landing.send('menu');
    act(() => {
      frame.dispatchEvent(new Event('load'));
    });
    expect(button()).not.toBeNull();
    expect(panel()).toBeNull();
    landing.port.close();
  });

  it('restores the site button when reports from the frame stop', async () => {
    const frame = await renderLanding();
    const landing = await connect(frame);
    await landing.send('ready');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const sent = landing.send('menu-trigger', { visible: true });
    await vi.advanceTimersByTimeAsync(20);
    await sent;
    expect(container.querySelector('.game-landing-menu button')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(container.querySelector('.game-landing-menu button')).not.toBeNull();
    landing.port.close();
  });

  it('ignores commands before ready', async () => {
    const frame = await renderLanding();
    const landing = await connect(frame);
    await landing.send('play');
    expect(playAction).not.toHaveBeenCalled();
    await landing.send('ready');
    await landing.send('play');
    expect(playAction).toHaveBeenCalledTimes(1);
    landing.port.close();
  });

  it('drops the channel once the frame navigates itself', async () => {
    const frame = await renderLanding();
    const landing = await connect(frame);
    await landing.send('ready');
    await act(async () => {
      frame.dispatchEvent(new Event('load'));
    });
    await landing.send('play');
    expect(playAction).not.toHaveBeenCalled();
    // Whatever loaded next cannot open a new channel, even with the nonce.
    const next = await connect(frame);
    await next.send('ready');
    await next.send('play');
    expect(playAction).not.toHaveBeenCalled();
    landing.port.close();
    next.port.close();
  });

  it('falls back to the default page when the landing never gets ready', async () => {
    vi.useFakeTimers();
    await renderLanding();
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(landingFrame()).toBeNull();
    expect(container.querySelector('.app-loading-screen')).toBeNull();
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

  it('switches language from the site menu and ignores the old document', async () => {
    const frame = await renderLanding();
    const old = await connect(frame);
    await old.send('ready');
    const trigger = container.querySelector<HTMLButtonElement>('.game-landing-menu .theater-more-btn')!;
    await act(async () => trigger.click());
    const languages = () => [
      ...container.querySelectorAll<HTMLButtonElement>('.game-landing-bar [role="menuitemradio"]'),
    ];
    expect(languages().map((button) => button.textContent)).toEqual(['PL', 'EN']);
    expect(languages().map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    await act(async () => {
      const changed = new Promise<string>((resolve) => i18n.once('languageChanged', resolve));
      languages()[0]!.click();
      await changed;
    });
    expect(localStorage.getItem('gamedevpl:lang')).toBe('pl');
    expect(container.querySelector('.game-landing-menu.is-open')).toBeNull();
    expect(fetchGamePage).toHaveBeenCalledTimes(1);
    const next = landingFrame()!;
    expect(next).not.toBe(frame);
    expect(next.getAttribute('src')).toContain('&lang=pl#');
    expect(frameNonce(next)).not.toBe(frameNonce(frame));
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();

    await old.send('play');
    await old.send('ready');
    expect(playAction).not.toHaveBeenCalled();
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();

    await act(async () => {
      next.dispatchEvent(new Event('load'));
    });
    const fresh = await connect(next);
    await fresh.send('ready');
    expect(container.querySelector('.game-landing--pending')).toBeNull();
    await fresh.send('menu-trigger', { visible: true });
    await fresh.send('menu');
    expect(languages().map((button) => button.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(languages()[1]?.getAttribute('aria-label')).toBe('Angielski');
    old.port.close();
    fresh.port.close();
  });

  it('opens store pages in a new tab, and nothing else', async () => {
    const tab = { opener: window } as unknown as Window;
    const open = vi.spyOn(window, 'open').mockReturnValue(tab);
    const store = 'https://apps.apple.com/app/id6848534387';
    const frame = await renderLanding({}, store);
    const landing = await connect(frame);
    await landing.send('ready');
    await landing.send('open', { url: 'https://apps.apple.com/app/id33333' });
    await landing.send('open', { url: 'https://evil.example/' });
    expect(open).not.toHaveBeenCalled();
    await landing.send('open', { url: store });
    expect(open).toHaveBeenCalledWith(store, '_blank');
    expect(tab.opener).toBeNull();
    open.mockRestore();
    landing.port.close();
  });

  it('offers the owner home and Studio and ignores legacy details commands', async () => {
    authUser = { uid: 'g:owner', handle: 'nightshift' };
    const frame = await renderLanding();
    const landing = await connect(frame);
    await landing.send('ready');
    await landing.send('details');
    expect(landingFrame()).toBe(frame);
    expect(container.querySelector('.game-page')).toBeNull();

    const menu = container.querySelector<HTMLButtonElement>('.game-landing-menu .theater-more-btn')!;
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    await act(async () => menu.click());
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    const links = [...container.querySelectorAll('.game-landing-menu [role="menuitem"]')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/studio/neon-courier']);
    landing.port.close();
  });

  it('puts a way home in the floating menu, since the site header is hidden', async () => {
    const onNavigate = vi.fn();
    const landing = await connect(await renderLanding({ onNavigate }));
    await landing.send('ready');

    const menu = container.querySelector<HTMLButtonElement>('.game-landing-menu .theater-more-btn')!;
    await act(async () => menu.click());
    const home = container.querySelector<HTMLAnchorElement>('.game-landing-menu a.game-landing-home')!;
    expect(container.querySelectorAll('.game-landing-menu [role="menuitem"]')).toHaveLength(1);
    const legal = container.querySelector<HTMLDetailsElement>('.game-landing-legal')!;
    expect(legal.open).toBe(false);
    await act(async () => legal.querySelector('summary')!.click());
    expect(legal.open).toBe(true);
    expect(legal.querySelector('a[href="/privacy"]')).not.toBeNull();
    expect(legal.querySelector('a[href$="#zglaszanie"]')).not.toBeNull();
    expect(home.getAttribute('href')).toBe('/');
    await act(async () => home.click());
    expect(onNavigate).toHaveBeenCalledWith('/');
    expect(container.querySelector('.game-landing-menu.is-open')).toBeNull();

    await act(async () => menu.click());
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(container.querySelector('.game-landing-menu.is-open')).toBeNull();
    landing.port.close();
  });

  it('ignores legacy details links and preserves the hash on a handle correction', async () => {
    window.history.replaceState(null, '', '/somebody_else/neon-courier?view=details#shots');
    const onCanonicalPath = vi.fn();
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage({ handle: 'somebody_else', onCanonicalPath });
    expect(onCanonicalPath).toHaveBeenCalledWith('/games/neon-courier?view=details#shots');
    expect(landingFrame()).not.toBeNull();
    expect(container.querySelector('.game-page')).toBeNull();
  });

  it('moves a game with a landing to /games/<slug>, and keeps it there', async () => {
    const onCanonicalPath = vi.fn();
    fetchGamePage.mockResolvedValue(pageData({ landing: { version: LANDING_VERSION } }));
    await renderPage({ handle: 'nightshift', onCanonicalPath });
    expect(onCanonicalPath).toHaveBeenCalledWith('/games/neon-courier');

    act(() => root?.unmount());
    fetchGamePage.mockClear();
    onCanonicalPath.mockClear();
    await renderPage({ handle: 'games', onCanonicalPath });
    expect(onCanonicalPath).not.toHaveBeenCalled();
  });

  it('sends /games/<slug> of a game without a landing to its creator', async () => {
    const onCanonicalPath = vi.fn();
    await renderPage({ handle: 'games', onCanonicalPath });
    expect(onCanonicalPath).toHaveBeenCalledWith('/nightshift/neon-courier');
  });

  it("shows the owner a build's landing at the game's address with ?landing=preview", async () => {
    window.history.replaceState(null, '', '/nightshift/neon-courier?landing=preview&version=v9');
    authUser = { uid: 'g:owner', handle: 'nightshift' };
    await renderPage();
    const frame = landingFrame()!;
    expect(frame.getAttribute('src')).toMatch(
      /^\/api\/games\/neon-courier\/landing\/preview\?version=v9&lang=en#gdpl-landing=/,
    );
    expect(container.querySelector('[data-testid="game-landing-preview"]')).not.toBeNull();
  });

  it('ignores ?landing=preview for a guest', async () => {
    window.history.replaceState(null, '', '/nightshift/neon-courier?landing=preview');
    authUser = null;
    await renderPage();
    expect(landingFrame()).toBeNull();
  });

  it('keeps the loader up while the preview API checks membership', async () => {
    window.history.replaceState(null, '', '/nightshift/neon-courier?landing=preview');
    authUser = { uid: 'g:other', handle: 'someone' };
    await renderPage();
    expect(landingFrame()?.getAttribute('src')).toContain('/landing/preview?version=latest');
    expect(container.querySelector('.app-loading-screen')).not.toBeNull();
    expect(container.querySelector('.game-page')).toBeNull();
  });
});
