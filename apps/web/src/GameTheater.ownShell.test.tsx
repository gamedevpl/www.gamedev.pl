// @vitest-environment jsdom

import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { messageFromFrame } from './test-utils/frameMessage.js';

vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: null, signInWithGoogleToken: vi.fn(), logout: vi.fn() }),
}));
vi.mock('./votesApi', () => ({
  fetchVotes: vi.fn().mockResolvedValue({ up: 0, down: 0, mine: null }),
  castVote: vi.fn(),
  clearVote: vi.fn(),
}));
vi.mock('./useScreenWakeLock', () => ({ useScreenWakeLock: () => undefined }));

const served = vi.hoisted(() => ({ ownShell: true }));
vi.mock('./PublishedGameFrame', () => ({
  PublishedGameFrame: function Frame({
    frameRef,
    onOwnShell,
  }: {
    frameRef?: React.Ref<HTMLIFrameElement>;
    onOwnShell?: (approved: boolean) => void;
  }) {
    useEffect(() => onOwnShell?.(served.ownShell), [onOwnShell]);
    return <iframe className="game-frame" title="game" ref={frameRef} />;
  },
}));

import { GameTheater, PLAYER_CHROME_IDLE_MS } from './GameTheater.js';
import { OWN_SHELL_LAPSE_MS } from './useOwnShell.js';

let container: HTMLDivElement;
let root: Root | null = null;
const onExit = vi.fn();

const send = (data: Record<string, unknown>) =>
  act(async () => {
    window.dispatchEvent(
      messageFromFrame(container.querySelector('iframe')!.contentWindow!, { source: 'gdpl-player', ...data }, 'null'),
    );
  });
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const query = (selector: string) => container.querySelector(selector);
const ownShell = () => query('.stage')!.classList.contains('is-own-shell');
const menuOpen = () => query('.theater-more')!.classList.contains('is-open');

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  vi.useFakeTimers();
  served.ownShell = true;
  onExit.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <GameTheater
        title="Brick Storm"
        badge={{ icon: 'sparkle', label: 'AI' }}
        source={{ slug: 'brick-storm' }}
        reportSlug="brick-storm"
        onExit={onExit}
      />,
    );
  });
});

afterEach(() => {
  act(() => root?.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('GameTheater with a game-drawn shell', () => {
  it('keeps the standard bar until the game reports its button', async () => {
    expect(ownShell()).toBe(false);
    await send({ type: 'own-shell', visible: true });
    expect(ownShell()).toBe(true);
  });

  it('never shows the reveal button over the game', async () => {
    await send({ type: 'own-shell', visible: true });
    await send({ type: 'activity' });
    await wait(PLAYER_CHROME_IDLE_MS + 100);
    expect(ownShell()).toBe(true);
    expect(query('.theater-reveal-btn')).toBeNull();
  });

  it('opens a menu that keeps the label, report, share, page link and exit', async () => {
    await send({ type: 'own-shell', visible: true });
    await send({ type: 'site-menu' });
    expect(menuOpen()).toBe(true);
    const panel = query('.theater-more-panel')!;
    expect(panel.contains(document.activeElement)).toBe(true);
    // Space right after opening must not leave the game.
    expect(document.activeElement!.classList.contains('theater-exit-item')).toBe(false);
    expect(panel.querySelector('.own-shell-badge')!.textContent).toContain('AI');
    expect(panel.querySelector('.report-btn')).not.toBeNull();
    expect(panel.querySelector('.share-btn')).not.toBeNull();
    expect(panel.querySelector('a[href*="brick-storm"]')).not.toBeNull();
    await act(async () => panel.querySelector<HTMLElement>('.theater-exit-item')!.click());
    expect(onExit).toHaveBeenCalledOnce();
  });

  it('leaves out the game menu row, which would resume a paused game', async () => {
    await send({ type: 'shell-menu' });
    expect(query('.theater-game-menu')).not.toBeNull();
    await send({ type: 'own-shell', visible: true });
    expect(query('.theater-game-menu')).toBeNull();
  });

  it('closes the menu when fullscreen ends', async () => {
    const setFullscreen = (element: Element | null) =>
      act(async () => {
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element });
        document.dispatchEvent(new Event('fullscreenchange'));
      });
    await send({ type: 'own-shell', visible: true });
    await setFullscreen(query('.stage'));
    await send({ type: 'site-menu' });
    expect(menuOpen()).toBe(true);
    await setFullscreen(null);
    expect(menuOpen()).toBe(false);
  });

  it('hands focus back to the game when the menu loses it on closing', async () => {
    await send({ type: 'own-shell', visible: true });
    await send({ type: 'site-menu' });
    (document.activeElement as HTMLElement).blur();
    await send({ type: 'pointer' });
    expect(document.activeElement).toBe(query('iframe'));
  });

  it('closes on a second tap of the game button', async () => {
    await send({ type: 'own-shell', visible: true });
    await send({ type: 'site-menu' });
    await wait(1000);
    // A tap in the frame reports the pointer first, then the button.
    await send({ type: 'pointer' });
    await send({ type: 'site-menu' });
    expect(menuOpen()).toBe(false);
    await wait(1000);
    await send({ type: 'site-menu' });
    expect(menuOpen()).toBe(true);
  });

  it('brings the bar back when the game goes silent, and yields again', async () => {
    await send({ type: 'own-shell', visible: true });
    await wait(OWN_SHELL_LAPSE_MS - 1500);
    await send({ type: 'own-shell', visible: true });
    await wait(OWN_SHELL_LAPSE_MS - 1500);
    expect(ownShell()).toBe(true);
    await wait(3000);
    expect(ownShell()).toBe(false);
    expect(query('.game-theater-bar')!.classList.contains('is-idle')).toBe(false);
    await send({ type: 'own-shell', visible: true });
    expect(ownShell()).toBe(true);
  });

  it('brings the bar back at once when the game hides its button', async () => {
    await send({ type: 'own-shell', visible: true });
    await send({ type: 'own-shell', visible: false });
    expect(ownShell()).toBe(false);
  });

  it('ignores a menu request without a reported button', async () => {
    await send({ type: 'site-menu' });
    expect(menuOpen()).toBe(false);
  });
});

it('ignores a game the server did not approve', async () => {
  act(() => root?.unmount());
  served.ownShell = false;
  root = createRoot(container);
  await act(async () => {
    root!.render(<GameTheater title="Brick Storm" source={{ slug: 'brick-storm' }} reportSlug="b" onExit={onExit} />);
  });
  await send({ type: 'own-shell', visible: true });
  await send({ type: 'site-menu' });
  expect(ownShell()).toBe(false);
  expect(menuOpen()).toBe(false);
});

describe('when the game draws the menu rows too', () => {
  type Offer = { type: string; menu?: { title: string; label: string; items: Array<{ id: string; label: string }> } };
  const offers = () => {
    const post = vi.spyOn(query('iframe')!.ownerDocument.querySelector('iframe')!.contentWindow!, 'postMessage');
    return () => post.mock.calls.map(([data]) => data as unknown as Offer).filter((data) => data.type === 'own-shell');
  };

  it('sends every row of its menu, with the title and the AI label', async () => {
    const sent = offers();
    await send({ type: 'shell-menu' });
    expect(query('.theater-game-menu')).not.toBeNull();
    await wait(OWN_SHELL_LAPSE_MS + 1100);
    expect(
      sent()
        .at(-1)!
        .menu!.items.map((item) => item.label),
    ).not.toContain('Menu');
    await send({ type: 'own-shell', visible: true, menu: true });
    await wait(50);
    const menu = sent().at(-1)!.menu!;
    expect(menu.title).toBe('Brick Storm');
    expect(menu.label).toContain('AI');
    const ids = menu.items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['sound', 'feedback', 'share', 'report', 'exit']));
    expect(menu.items.every((item) => item.label)).toBe(true);
    // One entry per rendered row, so a new row cannot get lost.
    const rows = query('.theater-more-panel')!.querySelectorAll('.theater-menu-item, .secondary-btn');
    expect(ids).toHaveLength(rows.length);
  });

  it('runs a chosen row without opening its own panel', async () => {
    await send({ type: 'own-shell', visible: true, menu: true });
    expect(query('.stage')!.classList.contains('is-own-menu')).toBe(true);
    await send({ type: 'site-action', id: 'exit' });
    expect(onExit).toHaveBeenCalledOnce();
    expect(menuOpen()).toBe(false);
  });

  it('runs a plain row while a form is still open', async () => {
    await send({ type: 'own-shell', visible: true, menu: true });
    const form = document.createElement('div');
    form.className = 'report-popover';
    query('.theater-more-panel')!.append(form);
    await send({ type: 'site-action', id: 'exit' });
    expect(onExit).toHaveBeenCalledOnce();
    form.remove();
  });

  it('ignores a row chosen without a tap', async () => {
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
    await send({ type: 'own-shell', visible: true, menu: true });
    await send({ type: 'site-action', id: 'exit' });
    await wait(700);
    Reflect.deleteProperty(navigator, 'userActivation');
    expect(onExit).not.toHaveBeenCalled();
  });

  it('ignores rows until the game holds the shell', async () => {
    await send({ type: 'site-action', id: 'exit' });
    expect(onExit).not.toHaveBeenCalled();
  });
});
