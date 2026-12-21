// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { messageFromFrame } from './test-utils/frameMessage.js';

const authState = vi.hoisted(() => ({ user: null as { uid: string } | null }));
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ ...authState, signInWithGoogleToken: vi.fn(), logout: vi.fn() }),
}));

const proposalsApi = vi.hoisted(() => ({ checkContributions: vi.fn() }));
vi.mock('./proposalsApi', async () => ({
  ...(await vi.importActual<typeof import('./proposalsApi')>('./proposalsApi')),
  checkContributions: proposalsApi.checkContributions,
}));

const votesApi = vi.hoisted(() => ({
  fetchVotes: vi.fn(),
  castVote: vi.fn(),
  clearVote: vi.fn(),
}));
vi.mock('./votesApi', () => votesApi);

vi.mock('./gamePlayer', async () => {
  const actual = await vi.importActual<typeof import('./gamePlayer')>('./gamePlayer');
  return {
    ...actual,
    // Keep the real useGamePlayer so bridge pointer messages exercise dismissMore.
    useGameTelemetry: () => undefined,
  };
});

vi.mock('./PublishedGameFrame', () => ({
  PublishedGameFrame: ({
    frameRef,
    language,
  }: {
    frameRef?: { current: HTMLIFrameElement | null };
    language?: string | null;
  }) => (
    <iframe
      className="game-frame"
      title="game"
      data-language={language ?? undefined}
      ref={frameRef as React.Ref<HTMLIFrameElement>}
    />
  ),
}));

vi.mock('./useScreenWakeLock', () => ({
  useScreenWakeLock: () => undefined,
}));

import type { GamePublisherIdentity } from '@gamedevpl/contract';
import { GameTheater, PLAYER_CHROME_IDLE_MS } from './GameTheater.js';
import { resetProposeEligibilityCache } from './proposeEligibility.js';
import { setVisitSessionForTesting, VisitSession, type WireVisitEvent } from './visitTelemetry.js';

let container: HTMLDivElement;
let root: Root | null = null;
const gameMessage = (init: MessageEventInit<unknown>) =>
  messageFromFrame(container.querySelector('iframe')!.contentWindow!, init.data, init.origin ?? 'null');
beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  authState.user = null;
  resetProposeEligibilityCache();
  proposalsApi.checkContributions.mockReset().mockResolvedValue({ canPropose: false });
  votesApi.fetchVotes.mockReset().mockResolvedValue({ up: 0, down: 0, mine: null });
  votesApi.castVote.mockReset();
  votesApi.clearVote.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container.remove();
});

async function draw(
  props: {
    controls?: string;
    onExit?: () => void;
    publisher?: GamePublisherIdentity | null;
  } = {},
) {
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <GameTheater
        title="Brick Storm"
        badge={{ icon: 'sparkle', label: 'AI' }}
        source={{ slug: 'brick-storm' }}
        reportSlug="brick-storm"
        onExit={props.onExit ?? (() => undefined)}
        controls={props.controls}
        publisher={props.publisher ?? null}
      />,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
}

async function click(element: Element | null) {
  await act(async () => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

async function pressEscape() {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
}

describe('GameTheater more menu', () => {
  it('offers Propose a change beside Leave feedback when the creator takes proposals', async () => {
    authState.user = { uid: 'player-1' };
    proposalsApi.checkContributions.mockResolvedValue({ canPropose: true });
    await draw();
    const panel = container.querySelector('.theater-more-panel')!;
    const feedback = panel.querySelector('.feedback-widget:not(.propose-change-widget)');
    const propose = panel.querySelector('.propose-change-widget');
    expect(propose?.textContent).toContain('Propose a change');
    expect(feedback?.nextElementSibling).toBe(propose);
    expect(proposalsApi.checkContributions).toHaveBeenCalledWith('brick-storm');
  });

  it('hides Propose a change when proposals are closed or the player is signed out', async () => {
    authState.user = { uid: 'player-1' };
    await draw();
    expect(container.querySelector('.propose-change-btn')).toBeNull();
    act(() => root?.unmount());
    authState.user = null;
    proposalsApi.checkContributions.mockResolvedValue({ canPropose: true });
    await draw();
    expect(container.querySelector('.propose-change-btn')).toBeNull();
    expect(proposalsApi.checkContributions).toHaveBeenCalledTimes(1);
  });

  it('keeps the hamburger icon when open and highlights it instead of turning into an X', async () => {
    await draw();
    const more = container.querySelector('.theater-more-btn') as HTMLButtonElement;
    expect(more).not.toBeNull();

    await act(async () => {
      more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.getAttribute('aria-haspopup')).toBe('menu');
    expect(container.querySelector('.theater-more.is-open')).not.toBeNull();
    expect(container.querySelectorAll('.exit-btn').length).toBe(1);
    expect(more.classList.contains('exit-btn')).toBe(false);
  });

  it('dismisses when the game bridge reports a pointerdown inside the iframe', async () => {
    await draw();
    const more = container.querySelector('.theater-more-btn') as HTMLButtonElement;

    await act(async () => {
      more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('.theater-more.is-open')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'pointer' },
          origin: 'null',
        }),
      );
    });

    expect(container.querySelector('.theater-more.is-open')).toBeNull();
  });

  it('opens the in-game menu once the game reports a shell menu', async () => {
    const player = await import('./gamePlayer.js');
    const post = vi.spyOn(player, 'postGameHostMessage').mockImplementation(() => undefined);
    const onExit = vi.fn();
    try {
      await draw({ onExit });
      expect(container.querySelector('.theater-game-menu')).toBeNull();
      await act(async () => {
        window.dispatchEvent(gameMessage({ data: { source: 'gdpl-player', type: 'shell-menu' }, origin: 'null' }));
      });
      expect(container.querySelector('.theater-more-btn')?.getAttribute('aria-label')).toBe('More actions');
      await click(container.querySelector('.theater-more-btn'));
      const menu = container.querySelector('.theater-game-menu') as HTMLButtonElement;
      expect(menu.textContent).toContain('Menu');
      await click(menu);
      expect(container.querySelector('.theater-more.is-open')).toBeNull();
      expect(onExit).not.toHaveBeenCalled();
      expect(post).toHaveBeenCalledWith(expect.anything(), { type: 'pressEscape' });
    } finally {
      post.mockRestore();
    }
  });

  it('keeps the reveal control on the right after the bar fades', async () => {
    vi.useFakeTimers();
    try {
      await draw();
      await act(async () => {
        (container.querySelector('iframe') as HTMLIFrameElement).focus();
        window.dispatchEvent(gameMessage({ data: { source: 'gdpl-player', type: 'pointer' }, origin: 'null' }));
      });
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS);
      });
      const bar = container.querySelector('.game-theater-bar') as HTMLElement;
      expect(bar.classList.contains('is-idle')).toBe(true);
      expect(container.querySelectorAll('.theater-reveal-btn').length).toBe(1);
      const reveal = container.querySelector('.theater-reveal-btn') as HTMLButtonElement;
      expect(reveal.classList.contains('theater-chrome-reveal')).toBe(false);
      await click(reveal);
      expect(bar.classList.contains('is-idle')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps menu-row icons the same size so labels share one left edge', async () => {
    await draw();
    const panel = container.querySelector('.theater-more-panel') as HTMLElement;
    expect(panel).not.toBeNull();

    const icons = panel.querySelectorAll(
      '.theater-menu-item > svg, .feedback-btn > svg, .share-btn > svg, .report-btn > svg',
    );
    expect(icons.length).toBeGreaterThanOrEqual(3);

    const widths = [...icons].map((icon) => icon.getAttribute('width'));
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).toBe('13');
  });
});

describe('GameTheater how-to-play', () => {
  const CONTROLS = 'Left/Right to move; Space to fire; M to mute';

  it('offers no how-to-play control for a game with no controls in the catalog', async () => {
    // Generated and draft games have no catalog entry, so the prop is absent entirely.
    await draw();
    expect(container.querySelector('.howto-btn')).toBeNull();

    act(() => {
      root?.unmount();
    });
    root = null;
    // A deep link that rendered before the catalog landed carries an empty string.
    await draw({ controls: '' });
    expect(container.querySelector('.howto-btn')).toBeNull();
  });

  it('opens the panel from the bar control', async () => {
    await draw({ controls: CONTROLS });
    const trigger = container.querySelector('.howto-btn');
    expect(trigger).not.toBeNull();

    await click(trigger);

    // The panel portals to the body, not into the theater's own subtree.
    expect(document.querySelector('.howto-card')).not.toBeNull();
    expect(
      [...document.querySelectorAll('.howto-row')].map((row) => [
        row.querySelector('dt')?.textContent,
        row.querySelector('dd')?.textContent,
      ]),
    ).toEqual([
      ['Left/Right', 'move'],
      ['Space', 'fire'],
      ['M', 'mute'],
    ]);
  });

  it('renders both copies of the control, the bar one and the menu one', async () => {
    // Which one is visible is CSS's job (the bar copy sheds at 900px, earlier than sound
    // and fullscreen, because otherwise the actions row grows until the vote widget
    // overlaps the game title). Both must exist so neither breakpoint leaves it
    // unreachable — jsdom applies no media queries, so this asserts presence, not layout.
    await draw({ controls: CONTROLS });
    expect(container.querySelector('.howto-bar')).not.toBeNull();
    await click(container.querySelector('.theater-more-btn'));
    expect(container.querySelector('.theater-more-panel .howto-menu')).not.toBeNull();
  });

  it('puts focus on the card when opened from the More menu, not on the exit button behind it', async () => {
    // The phone path: the bar trigger is display:none there, so the menu row is the only
    // way in. Opening the menu changes `moreOpen`, which used to re-run the theater's
    // focus effect and pull focus back onto Exit — with the modal card on screen, Enter
    // then left the game.
    await draw({ controls: CONTROLS });
    await click(container.querySelector('.theater-more-btn'));
    const menuItem = container.querySelector('.theater-more-panel .howto-menu');
    expect(menuItem).toBeTruthy();

    await click(menuItem ?? null);

    expect(document.querySelector('.howto-card')).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.howto-close'));
    expect(container.querySelector('.theater-more.is-open')).toBeNull();
  });

  it('closes the card when the game goes fullscreen, and reveal button remounts controls', async () => {
    await draw({ controls: CONTROLS });
    await click(container.querySelector('.howto-btn'));
    expect(document.querySelector('.howto-card')).not.toBeNull();

    const stage = container.querySelector('.stage') as HTMLElement;
    Object.defineProperty(document, 'fullscreenElement', { value: stage, configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    expect(container.querySelector('.game-theater-bar')).toBeNull();
    expect(document.querySelector('.howto-card')).toBeNull();

    const reveal = container.querySelector('.theater-reveal-btn') as HTMLButtonElement;
    expect(reveal).not.toBeNull();
    await click(reveal);
    expect(container.querySelector('.game-theater-bar')).not.toBeNull();
    expect(container.querySelector('.theater-reveal-btn')).toBeNull();
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
  });

  it('Escape closes the panel first and only exits the game on a second press', async () => {
    const onExit = vi.fn();
    await draw({ controls: CONTROLS, onExit });
    await click(container.querySelector('.howto-btn'));
    expect(document.querySelector('.howto-card')).not.toBeNull();

    await pressEscape();
    expect(document.querySelector('.howto-card')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();

    await pressEscape();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('an Escape relayed from inside the sandboxed game also closes the panel first', async () => {
    const onExit = vi.fn();
    await draw({ controls: CONTROLS, onExit });
    await click(container.querySelector('.howto-btn'));

    await act(async () => {
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'key', key: 'Escape' },
          origin: 'null',
        }),
      );
    });

    expect(document.querySelector('.howto-card')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
  });

  it('stops exiting on Escape once the game reports its own shell menu', async () => {
    const onExit = vi.fn();
    await draw({ controls: CONTROLS, onExit });

    await act(async () => {
      window.dispatchEvent(gameMessage({ data: { source: 'gdpl-player', type: 'shell-menu' }, origin: 'null' }));
    });
    await act(async () => {
      window.dispatchEvent(
        gameMessage({ data: { source: 'gdpl-player', type: 'key', key: 'Escape' }, origin: 'null' }),
      );
    });

    expect(onExit).not.toHaveBeenCalled();
  });

  it("exits on the pause menu's Quit Game signal even after the game reported a shell menu", async () => {
    const onExit = vi.fn();
    await draw({ controls: CONTROLS, onExit });

    await act(async () => {
      window.dispatchEvent(gameMessage({ data: { source: 'gdpl-player', type: 'shell-menu' }, origin: 'null' }));
    });
    await act(async () => {
      window.dispatchEvent(gameMessage({ data: { source: 'gdpl-player', type: 'exit-game' }, origin: 'null' }));
    });

    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe('GameTheater controls reported by the game', () => {
  const CATALOG_CONTROLS = 'Left/Right to move; Space to fire; M to mute';

  /** Relay a bridge message the way an opaque-origin frame does. */
  async function report(payload: Record<string, unknown>) {
    await act(async () => {
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'controls', ...payload },
          origin: 'null',
        }),
      );
    });
  }

  it('offers how-to-play on a deep link, where the catalog never arrives', async () => {
    // The gap this closes: /play/<slug> renders from a placeholder entry whose `controls`
    // is empty, because the catalog is fetched on the home route only. The game document
    // is the only source of truth there — and it is always present, because it is the
    // thing being played.
    await draw({ controls: '' });
    expect(container.querySelector('.howto-btn')).toBeNull();

    await report({ rows: [{ keys: 'Z/X', action: 'Rotate' }] });

    const trigger = container.querySelector('.howto-btn');
    expect(trigger).not.toBeNull();
    await click(trigger);
    expect(
      [...document.querySelectorAll('.howto-row')].map((row) => [
        row.querySelector('dt')?.textContent,
        row.querySelector('dd')?.textContent,
      ]),
    ).toEqual([['Z/X', 'Rotate']]);
  });

  it('lets the game overrule the catalog, which is a spec claim about it', async () => {
    await draw({ controls: CATALOG_CONTROLS });
    await report({ rows: [{ keys: 'A/D', action: 'Skręt' }] });
    await click(container.querySelector('.howto-btn'));
    expect([...document.querySelectorAll('.howto-row dd')].map((cell) => cell.textContent)).toEqual(['Skręt']);
  });

  it('keeps the catalog rows when a later report says nothing', async () => {
    // The bridge re-sends after i18n and after GameKit wires input. An empty re-send
    // must not blank a card that already had content.
    await draw({ controls: CATALOG_CONTROLS });
    await report({ rows: [], kit: [], hint: '' });
    await click(container.querySelector('.howto-btn'));
    expect(document.querySelectorAll('.howto-row').length).toBe(3);
  });

  it('ignores a controls report that did not come from this game frame', async () => {
    await draw({ controls: '' });
    await act(async () => {
      // Same shape, wrong origin — another window trying to put text on our card.
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'controls', rows: [{ keys: 'X', action: 'Spoofed' }] },
          origin: 'https://evil.example',
        }),
      );
    });
    expect(container.querySelector('.howto-btn')).toBeNull();
  });
});

describe('GameTheater how-to-play reachability', () => {
  /**
   * jsdom implements no matchMedia, so a breakpoint has to be stated to be tested.
   * `width` here is the viewport the component should believe it is on.
   */
  function stubViewport(width: number) {
    const listeners = new Set<() => void>();
    (window as unknown as Record<string, unknown>).matchMedia = (query: string) => {
      const limit = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
      return {
        matches: width <= limit,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      };
    };
    return () => delete (window as unknown as Record<string, unknown>).matchMedia;
  }

  async function drawDraft() {
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <GameTheater
          title="Draft"
          badge={{ icon: 'rocket', label: 'AI' }}
          source={{ html: '<canvas></canvas>' }}
          onExit={() => undefined}
        />,
      );
    });
    await act(async () => {
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'controls', rows: [{ keys: 'W', action: 'Jump' }] },
          origin: 'null',
        }),
      );
    });
  }

  it('renders the More menu for a slug-less game at a width where the bar copy is hidden', async () => {
    // The bar copy sheds at 900px but the menu only existed below 768px, so between the
    // two a game with no `reportSlug` — a draft or a generated game, which have no catalog
    // entry but do report their own controls over the bridge — had the bar copy hidden by
    // CSS and no menu to fall back to, and the control vanished. Unreachable while the
    // catalog was the only source; reachable the moment the game itself became one.
    const restore = stubViewport(820);
    try {
      await drawDraft();
      expect(container.querySelector('.theater-more')).not.toBeNull();
      const menuItems = [...container.querySelectorAll('.theater-more-panel .theater-menu-item')];
      expect(menuItems.some((el) => el.textContent?.includes('How to play'))).toBe(true);
    } finally {
      restore();
    }
  });

  it('does not grow a More menu on a wide screen, where the bar copy is the route', async () => {
    // The menu must not appear just because a game has controls: on a wide screen the bar
    // copy is visible, and an otherwise-empty overflow menu is the thing `isNarrow` was
    // introduced to avoid.
    const restore = stubViewport(1280);
    try {
      await drawDraft();
      expect(container.querySelector('.howto-btn')).not.toBeNull();
      expect(container.querySelector('.theater-more')).toBeNull();
    } finally {
      restore();
    }
  });
});

describe('GameTheater how-to-play visit telemetry', () => {
  let batches: Array<{ events: WireVisitEvent[] }>;
  let session: VisitSession;

  beforeEach(() => {
    batches = [];
    session = new VisitSession('visit-howto', Date.now(), (body) => {
      batches.push(body);
    });
    setVisitSessionForTesting(session);
  });

  afterEach(() => {
    setVisitSessionForTesting(null);
  });

  it('stays visible until gameplay begins, then fades after an inactivity grace period', async () => {
    vi.useFakeTimers();
    try {
      await draw();
      const bar = container.querySelector('.game-theater-bar') as HTMLElement;
      expect(bar.classList.contains('is-idle')).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(12_000);
      });
      expect(bar.classList.contains('is-idle')).toBe(false);

      await act(async () => {
        (container.querySelector('iframe') as HTMLIFrameElement).focus();
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'pointer' },
            origin: 'null',
          }),
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS - 1);
      });
      expect(bar.classList.contains('is-idle')).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(bar.classList.contains('is-idle')).toBe(true);
      expect(bar.getAttribute('aria-hidden')).toBe('true');
      const reveal = container.querySelector('.theater-reveal-btn') as HTMLButtonElement | null;
      expect(reveal).not.toBeNull();
      expect(reveal!.getAttribute('aria-label')).toBe('Show controls');

      await act(async () => {
        reveal!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(bar.classList.contains('is-idle')).toBe(false);
      expect(container.querySelector('.theater-reveal-btn')).toBeNull();
      expect(container.querySelector('.theater-more.is-open')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS);
      });
      expect(bar.classList.contains('is-idle')).toBe(true);
      expect(container.querySelector('.theater-reveal-btn')).not.toBeNull();

      // Play activity must not un-fade the bar — mouse-aim games move the pointer
      // constantly, and a click-heavy tactics game would flap the chrome on every tap.
      await act(async () => {
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'activity' },
            origin: 'null',
          }),
        );
      });
      expect(bar.classList.contains('is-idle')).toBe(true);
      expect(container.querySelector('.theater-reveal-btn')).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'pointer' },
            origin: 'null',
          }),
        );
      });
      expect(bar.classList.contains('is-idle')).toBe(true);

      // The report path (DSA art. 16) stays reachable once the peek brings the bar
      // back — without remounting or moving controls.
      await act(async () => {
        (container.querySelector('.theater-reveal-btn') as HTMLButtonElement).click();
      });
      expect(bar.classList.contains('is-idle')).toBe(false);
      expect(container.querySelector('a.report-btn')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not postpone the hide clock when gameplay repeats input', async () => {
    vi.useFakeTimers();
    try {
      await draw();
      const frame = container.querySelector('iframe') as HTMLIFrameElement;
      const bar = container.querySelector('.game-theater-bar') as HTMLElement;

      await act(async () => {
        frame.focus();
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'activity' },
            origin: 'null',
          }),
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(Math.floor(PLAYER_CHROME_IDLE_MS / 2));
      });
      expect(bar.classList.contains('is-idle')).toBe(false);

      await act(async () => {
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'activity' },
            origin: 'null',
          }),
        );
        vi.advanceTimersByTime(Math.ceil(PLAYER_CHROME_IDLE_MS / 2));
      });

      expect(bar.classList.contains('is-idle')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the game from the phone menu instead of a bar button', async () => {
    const onExit = vi.fn();
    await draw({ onExit });
    const item = container.querySelector('.theater-exit-item') as HTMLButtonElement;
    expect(item.textContent).toContain('Exit game');
    expect(item.classList.contains('theater-mobile-chrome')).toBe(true);
    expect(
      container.querySelector('.game-theater-actions > .exit-btn')?.classList.contains('theater-desktop-chrome'),
    ).toBe(true);

    await click(container.querySelector('.theater-more-btn'));
    await click(item);
    expect(onExit).toHaveBeenCalledOnce();
  });

  it('keeps Close off the corner the reveal thumb occupies', async () => {
    const onExit = vi.fn();
    await draw({ onExit });
    const actions = container.querySelector('.game-theater-actions') as HTMLElement;
    const hide = actions.querySelector('.theater-hide-btn') as HTMLButtonElement;
    const exit = actions.querySelector(':scope > .exit-btn') as HTMLButtonElement;

    // Hide is the last control, in the same top-right slot as the reveal chevron.
    expect(actions.lastElementChild).toBe(hide);
    expect(exit.nextElementSibling).toBe(hide);

    await click(hide);
    const reveal = container.querySelector('.theater-reveal-btn') as HTMLButtonElement;
    expect(reveal).not.toBeNull();

    // A press must not swap the corner for Close before the finger lifts.
    await act(async () => {
      reveal.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    });
    expect(container.querySelector('.theater-reveal-btn')).toBe(reveal);
    expect(onExit).not.toHaveBeenCalled();

    await click(reveal);
    expect(container.querySelector('.theater-reveal-btn')).toBeNull();
    expect(container.querySelector('.game-theater-bar')?.classList.contains('is-idle')).toBe(false);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('keeps controls hidden after an explicit hide until the player reveals them', async () => {
    await draw();
    const bar = container.querySelector('.game-theater-bar') as HTMLElement;
    const hide = container.querySelector('.theater-hide-btn') as HTMLButtonElement;

    expect(hide.getAttribute('aria-label')).toBe('Hide controls');
    expect(hide.querySelector('[data-icon="chevronUp"]')).not.toBeNull();
    await click(hide);
    expect(bar.classList.contains('is-idle')).toBe(true);
    expect(container.querySelector('.theater-reveal-btn')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'end', outcome: 'lost' },
          origin: 'null',
        }),
      );
      window.dispatchEvent(
        gameMessage({
          data: { source: 'gdpl-player', type: 'activity' },
          origin: 'null',
        }),
      );
    });
    expect(bar.classList.contains('is-idle')).toBe(true);

    await click(container.querySelector('.theater-reveal-btn'));
    expect(bar.classList.contains('is-idle')).toBe(false);
  });

  it('pins the bar while one of its controls is focused', async () => {
    vi.useFakeTimers();
    try {
      await draw();
      const frame = container.querySelector('iframe') as HTMLIFrameElement;
      const more = container.querySelector('.theater-more-btn') as HTMLButtonElement;
      const bar = container.querySelector('.game-theater-bar') as HTMLElement;

      await act(async () => {
        frame.focus();
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'pointer' },
            origin: 'null',
          }),
        );
        more.focus();
      });
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS * 2);
      });
      expect(bar.classList.contains('is-idle')).toBe(false);

      await act(async () => frame.focus());
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS);
      });
      expect(bar.classList.contains('is-idle')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reveals and pins the bar at game over until the next gameplay input', async () => {
    vi.useFakeTimers();
    try {
      await draw();
      const frame = container.querySelector('iframe') as HTMLIFrameElement;
      const bar = container.querySelector('.game-theater-bar') as HTMLElement;

      await act(async () => {
        frame.focus();
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'pointer' },
            origin: 'null',
          }),
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS);
      });
      expect(bar.classList.contains('is-idle')).toBe(true);

      await act(async () => {
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'end', outcome: 'lost' },
            origin: 'null',
          }),
        );
      });
      expect(bar.classList.contains('is-idle')).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS * 2);
      });
      expect(bar.classList.contains('is-idle')).toBe(false);

      await act(async () => {
        window.dispatchEvent(
          gameMessage({
            data: { source: 'gdpl-player', type: 'activity' },
            origin: 'null',
          }),
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(PLAYER_CHROME_IDLE_MS);
      });
      expect(bar.classList.contains('is-idle')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('records via and same-card reopen for a published play', async () => {
    await draw({ controls: 'Arrow keys to move' });
    await click(container.querySelector('.howto-btn'));
    await click(container.querySelector('.howto-close'));
    await click(container.querySelector('.howto-btn'));
    session.flush();

    const opens = batches.flatMap((batch) => batch.events).filter((event) => event.type === 'how_to_play_opened');
    expect(opens).toEqual([
      expect.objectContaining({ type: 'how_to_play_opened', via: 'bar' }),
      expect.objectContaining({ type: 'how_to_play_opened', via: 'bar', reopen: true }),
    ]);
    expect(opens[0]).not.toHaveProperty('reopen');
  });

  it('does not record how_to_play_opened for a draft theater', async () => {
    // Draft / generated theaters share the card UI but must not enter the open-rate
    // numerator against a denominator that only counts published plays.
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <GameTheater
          title="Draft"
          badge={{ icon: 'rocket', label: 'AI' }}
          source={{ html: '<canvas></canvas>' }}
          onExit={() => undefined}
          controls="Space to jump"
        />,
      );
    });
    await click(container.querySelector('.howto-btn'));
    session.flush();
    expect(batches.flatMap((batch) => batch.events)).toEqual([]);
  });
});

describe('GameTheater publisher', () => {
  const publisher: GamePublisherIdentity = {
    legalName: 'TANCZYK Grzegorz Tańczyk',
    legalNameEn: 'TANCZYK Grzegorz Tanczyk',
    registrationNumber: '5361755484',
    registeredAddress: 'ul. Zawodzie 20, 80-726 Gdańsk',
  };

  it('names the declared publisher in the byline and opens its card', async () => {
    await draw({ publisher });
    const byline = container.querySelector('.theater-author-button') as HTMLButtonElement;
    expect(byline.textContent).toBe('TANCZYK Grzegorz Tanczyk');
    expect(container.querySelector('.theater-author')?.textContent).not.toContain('gamedev.pl');
    await click(byline);
    const card = document.body.querySelector('.publisher-card');
    expect(card?.textContent).toContain('TANCZYK Grzegorz Tańczyk');
    expect(card?.textContent).toContain('5361755484');
    expect(card?.textContent).toContain('ul. Zawodzie 20, 80-726 Gdańsk');
    await pressEscape();
    expect(document.body.querySelector('.publisher-card')).toBeNull();
  });

  it('keeps the platform byline when no publisher is declared', async () => {
    await draw();
    expect(container.querySelector('.theater-author-button')).toBeNull();
    expect(container.querySelector('.theater-author')?.textContent).toContain('gamedev.pl');
  });
});

describe('GameTheater game language', () => {
  const KEY = 'gamedevpl:game-lang:brick-storm';
  const picker = () => container.querySelector<HTMLSelectElement>('.theater-language select');
  const frame = () => container.querySelector('iframe')!;

  async function report(languages: unknown, current: string, live = true) {
    await act(async () => {
      window.dispatchEvent(
        gameMessage({ data: { source: 'gdpl-player', type: 'languages', languages, current, live } }),
      );
    });
  }
  async function pick(code: string) {
    await act(async () => {
      picker()!.value = code;
      picker()!.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  afterEach(() => localStorage.removeItem(KEY));

  it('offers exactly the languages the game reports, under their own names', async () => {
    await draw();
    expect(picker()).toBeNull();
    await report(['en'], 'en');
    expect(picker()).toBeNull();
    await report(['en', 'pl', 'de', '"><b>', 7], 'en');
    expect([...picker()!.options].map((option) => option.text)).toEqual(['English', 'Polski', 'Deutsch']);
    expect(picker()!.value).toBe('en');
  });

  it('switches a live game in place, remembers it, and leaves the site language alone', async () => {
    await draw();
    await report(['en', 'pl', 'de'], 'en');
    const post = vi.spyOn(frame().contentWindow!, 'postMessage');
    await pick('de');
    expect(post.mock.calls.map(([message]) => message)).toContainEqual(
      expect.objectContaining({ source: 'gdpl-host', type: 'setLanguage', language: 'de' }),
    );
    expect(frame().dataset.language).toBeUndefined();
    expect(localStorage.getItem(KEY)).toBe('de');
    expect(i18n.language).toBe('en');
  });

  it('rebuilds the document for a kit that cannot switch live', async () => {
    await draw();
    await report(['en', 'pl'], 'en', false);
    await pick('pl');
    expect(frame().dataset.language).toBe('pl');
  });

  it('opens in the remembered language, also without a report slug as in Studio', async () => {
    localStorage.setItem(KEY, 'de');
    root = createRoot(container);
    act(() => root!.render(<GameTheater title="Game" source={{ slug: 'brick-storm' }} onExit={() => undefined} />));
    expect(frame().dataset.language).toBe('de');
  });
});
