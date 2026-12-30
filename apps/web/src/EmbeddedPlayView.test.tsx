// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedPlayView } from './EmbeddedPlayView.js';
import i18n from './i18n/index.js';
import { setVisitSessionForTesting, VisitSession } from './visitTelemetry.js';
import { resetDraftPlayLinkForTesting } from './draftPlayLink.js';
import { PLAYER_CHROME_IDLE_MS } from './usePlayerChromeIdle.js';
import { messageFromFrame } from './test-utils/frameMessage.js';

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve();
  }
}

function serveBawidev() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (String(input).endsWith('/api/games/bawidev')) {
      const game = { slug: 'bawidev', title: 'Bawidev', html: '<!doctype html><html><body></body></html>' };
      return new Response(JSON.stringify(game), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 202 });
  });
}

describe('EmbeddedPlayView', () => {
  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    window.history.pushState(null, '', '/embed/bawidev');
    resetDraftPlayLinkForTesting();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.body.classList.remove('player-open');
    window.history.pushState(null, '', '/');
    setVisitSessionForTesting(null);
    vi.restoreAllMocks();
  });

  it('boots the game inside the sandboxed GameFrame with zero sign-in UI and records embed steps', async () => {
    const sent: unknown[] = [];
    const session = new VisitSession('44444444-4444-4444-8444-444444444444', 0, (body) => sent.push(body));
    setVisitSessionForTesting(session);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/games/bawidev')) {
        return new Response(
          JSON.stringify({
            slug: 'bawidev',
            title: 'Bawidev',
            html: '<!doctype html><html><body><canvas></canvas></body></html>',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(EmbeddedPlayView, { slug: 'bawidev' }));
      await flush();
    });

    const iframe = container.querySelector<HTMLIFrameElement>('iframe.game-frame');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
    expect(iframe?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(container.querySelector('.google-sign-in')).toBeNull();
    expect(container.querySelector('.app-header')).toBeNull();

    const badge = container.querySelector<HTMLAnchorElement>('.embed-player__badge');
    expect(badge?.getAttribute('href')).toBe('/play/bawidev?utm_source=embed&utm_medium=iframe');
    expect(badge?.getAttribute('target')).toBe('_blank');
    expect(badge?.getAttribute('rel')).toBe('noopener');

    await act(async () => {
      badge?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    session.flush();
    const events = sent.flatMap(
      (body) => (body as { events: Array<{ type: string; step?: string; via?: string }> }).events,
    );
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'embed_step', step: 'shown' }),
        expect.objectContaining({ type: 'embed_step', step: 'play_started' }),
        expect.objectContaining({ type: 'embed_step', step: 'open_on_site' }),
        expect.objectContaining({ type: 'play_started', via: 'embed' }),
      ]),
    );

    await act(async () => root.unmount());
  });

  it('waits for an explicit Play click when ?cover=1 is requested', async () => {
    window.history.pushState(null, '', '/embed/bawidev?cover=1');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/games/bawidev')) {
        return new Response(
          JSON.stringify({
            slug: 'bawidev',
            title: 'Bawidev',
            html: '<!doctype html><html><body><canvas></canvas></body></html>',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(EmbeddedPlayView, { slug: 'bawidev' }));
      await flush();
    });

    expect(container.querySelector('iframe.game-frame')).toBeNull();
    const playBtn = container.querySelector<HTMLButtonElement>('button.embed-player__cta');
    expect(playBtn?.textContent).toContain('Bawidev');

    await act(async () => {
      playBtn?.click();
      await flush();
    });

    expect(container.querySelector('iframe.game-frame')).not.toBeNull();
    await act(async () => root.unmount());
  });

  it('shows a clean account-free fallback when the API refuses the game (401)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(createElement(EmbeddedPlayView, { slug: 'private-game' }));
      await flush();
    });

    expect(container.querySelector('iframe.game-frame')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/cannot be embedded/i);
    const link = container.querySelector<HTMLAnchorElement>('a.embed-player__cta');
    expect(link?.getAttribute('href')).toBe('/play/private-game?utm_source=embed&utm_medium=iframe');
    expect(container.querySelector('.google-sign-in')).toBeNull();

    await act(async () => root.unmount());
  });
  it('redeems an app play code before reading the game, and strips it from the address', async () => {
    const code = 'a'.repeat(43);
    window.history.pushState(null, '', `/embed/bawidev#play=${code}`);
    const calls: Array<{ url: string; hash: string; body?: unknown; grant?: string | null }> = [];
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const grant = new Headers(init?.headers).get('x-gdp-draft-play');
      calls.push({ url, hash: window.location.hash, body: init?.body, grant });
      if (url.endsWith('/api/games/bawidev')) {
        const game = { slug: 'bawidev', title: 'Bawidev', html: '<!doctype html><html><body></body></html>' };
        if (grant !== 'signed-grant') return new Response('{}', { status: 401 });
        return new Response(JSON.stringify(game), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ slug: 'bawidev', grant: 'signed-grant', expiresAt }), { status: 200 });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(EmbeddedPlayView, { slug: 'bawidev' }));
      await flush();
    });
    await act(async () => {
      await flush();
    });

    const redeem = calls.findIndex((call) => call.url.endsWith('/api/draft-play/redeem'));
    const read = calls.findIndex((call) => call.url.endsWith('/api/games/bawidev'));
    expect(redeem).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThan(redeem);
    expect(JSON.parse(String(calls[redeem].body))).toEqual({ code, slug: 'bawidev' });
    expect(calls.every((call) => !call.url.includes(code) && call.hash === '')).toBe(true);
    expect(window.location.pathname + window.location.hash).toBe('/embed/bawidev');
    expect(container.querySelector('iframe.game-frame')).not.toBeNull();
    await act(async () => root.unmount());

    // A reload has no code; tab storage still holds the grant.
    resetDraftPlayLinkForTesting();
    calls.length = 0;
    const again = createRoot(container);
    await act(async () => {
      again.render(createElement(EmbeddedPlayView, { slug: 'bawidev' }));
      await flush();
    });
    await act(async () => {
      await flush();
    });
    expect(calls.some((call) => call.url.endsWith('/api/draft-play/redeem'))).toBe(false);
    expect(calls.find((call) => call.url.endsWith('/api/games/bawidev'))?.grant).toBe('signed-grant');
    expect(container.querySelector('iframe.game-frame')).not.toBeNull();
    await act(async () => again.unmount());
    window.sessionStorage.clear();
  });
});

describe('EmbeddedPlayView HUD while playing', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    window.history.pushState(null, '', '/embed/bawidev');
    resetDraftPlayLinkForTesting();
    serveBawidev();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(EmbeddedPlayView, { slug: 'bawidev' }));
      await flush();
    });
    // The frame takes start-up focus on load; settle it first.
    const frame = container.querySelector('iframe.game-frame') as HTMLIFrameElement;
    await act(async () => {
      await new Promise<void>((resolve) => {
        const fallback = setTimeout(resolve, 1000);
        frame.addEventListener('load', () => {
          clearTimeout(fallback);
          resolve();
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    document.body.innerHTML = '';
    document.body.classList.remove('player-open');
    window.history.pushState(null, '', '/');
    vi.restoreAllMocks();
  });

  const hud = () => container.querySelector('.embed-player__hud') as HTMLElement;
  const reveal = () => container.querySelector<HTMLButtonElement>('.embed-player__reveal');
  const soundButton = () => hud().querySelector('button') as HTMLButtonElement;

  async function fromGame(data: Record<string, unknown>) {
    const frame = container.querySelector('iframe.game-frame') as HTMLIFrameElement;
    await act(async () => {
      window.dispatchEvent(messageFromFrame(frame.contentWindow!, { source: 'gdpl-player', ...data }));
    });
  }

  async function advance(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  }

  async function playUntilIdle() {
    await fromGame({ type: 'pointer' });
    await advance(PLAYER_CHROME_IDLE_MS);
    expect(hud().classList.contains('is-idle')).toBe(true);
  }

  it('keeps the badge on screen until the player first touches the game', async () => {
    await advance(PLAYER_CHROME_IDLE_MS * 4);
    expect(hud().classList.contains('is-idle')).toBe(false);
    expect(hud().getAttribute('aria-hidden')).toBe('false');
    expect(hud().querySelector('.embed-player__badge')).not.toBeNull();
    expect(reveal()).toBeNull();
  });

  it('fades after the first input so the top-right corner (the game pause) is clickable', async () => {
    await fromGame({ type: 'pointer' });
    await advance(PLAYER_CHROME_IDLE_MS - 1);
    expect(hud().classList.contains('is-idle')).toBe(false);
    await advance(1);

    expect(hud().classList.contains('is-idle')).toBe(true);
    expect(hud().getAttribute('aria-hidden')).toBe('true');
    // EmbeddedPlayView.css.test.ts pins is-idle to pointer-events: none.
    expect(reveal()?.getAttribute('aria-label')).toBe('Show controls');

    // Gameplay input alone never brings the HUD back over the game.
    await fromGame({ type: 'activity' });
    await fromGame({ type: 'pointer' });
    expect(hud().classList.contains('is-idle')).toBe(true);
  });

  it('turns sound back on after the HUD returns', async () => {
    await fromGame({ type: 'sound', muted: true });
    expect(soundButton().getAttribute('aria-label')).toBe('Unmute sound');
    await playUntilIdle();

    await act(async () => {
      reveal()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    expect(hud().classList.contains('is-idle')).toBe(false);
    expect(reveal()).toBeNull();

    await act(async () => soundButton().click());
    expect(soundButton().getAttribute('aria-pressed')).toBe('false');
    expect(soundButton().getAttribute('aria-label')).toBe('Mute sound');
  });

  it('hands keyboard focus to the HUD on a keyboard reveal and holds it while focused', async () => {
    await playUntilIdle();
    await act(async () => {
      reveal()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    });
    expect(document.activeElement).toBe(soundButton());
    await advance(PLAYER_CHROME_IDLE_MS * 2);
    expect(hud().classList.contains('is-idle')).toBe(false);
  });

  it('comes back when the game reports the run ended', async () => {
    await playUntilIdle();
    await fromGame({ type: 'end', outcome: 'lost' });
    expect(hud().classList.contains('is-idle')).toBe(false);
    expect(reveal()).toBeNull();
  });
});
