// @vitest-environment jsdom
import { documentMessage } from './test-utils/frameMessage.js';

import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameFrame } from './GameFrame.js';
import { parseGameSaveMessage, useGameSaveBridge } from './gameSave.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';

/**
 * The bridge is the piece with a trust boundary on both sides: hostile generated code
 * on one, a real authenticated API on the other. These tests drive it the way the
 * product does — a real iframe posting real messages — rather than asserting on its
 * internals.
 */

function frame(payload: Record<string, unknown>) {
  return { ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION, ...payload };
}

describe('parseGameSaveMessage', () => {
  it('accepts the three requests a game may make', () => {
    expect(parseGameSaveMessage(frame({ t: 'save:hello', version: 2 }))).toEqual({ t: 'save:hello', version: 2 });
    expect(parseGameSaveMessage(frame({ t: 'save:put', data: '{"a":1}', version: 2 }))).toEqual({
      t: 'save:put',
      data: '{"a":1}',
      version: 2,
    });
    expect(parseGameSaveMessage(frame({ t: 'save:clear' }))).toEqual({ t: 'save:clear' });
    expect(parseGameSaveMessage(frame({ t: 'save:load' }))).toEqual({ t: 'save:load' });
  });

  it('drops anything outside the namespace or protocol version', () => {
    expect(parseGameSaveMessage({ t: 'save:clear' })).toBeNull();
    expect(parseGameSaveMessage({ ns: 'other', v: PROTOCOL_VERSION, t: 'save:clear' })).toBeNull();
    expect(parseGameSaveMessage({ ns: BRIDGE_NAMESPACE, v: 99, t: 'save:clear' })).toBeNull();
    expect(parseGameSaveMessage(null)).toBeNull();
    expect(parseGameSaveMessage('save:clear')).toBeNull();
  });

  it('drops a write whose payload is not a string, or is too large to keep', () => {
    expect(parseGameSaveMessage(frame({ t: 'save:put', data: { level: 1 } }))).toBeNull();
    expect(parseGameSaveMessage(frame({ t: 'save:put', data: '' }))).toBeNull();
    expect(parseGameSaveMessage(frame({ t: 'save:put', data: 'x'.repeat(300 * 1024) }))).toBeNull();
  });

  it('normalizes a nonsense version rather than passing it on', () => {
    const helloVersion = (version: unknown) => {
      const parsed = parseGameSaveMessage(frame({ t: 'save:hello', version }));
      return parsed?.t === 'save:hello' ? parsed.version : undefined;
    };
    expect(helloVersion(-5)).toBe(1);
    expect(helloVersion('two')).toBe(1);
    expect(helloVersion(Infinity)).toBe(1);
  });
});

/** Mounts the bridge over a real iframe and returns handles to drive it. */
function Harness({ slug }: { slug?: string }) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useGameSaveBridge(frameRef, slug);
  return <iframe ref={frameRef} title="game" />;
}

function FrameHarness({ html }: { html: string }) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useGameSaveBridge(frameRef, 'crypt-delver');
  return <GameFrame title="game" html={html} frameRef={frameRef} autoFocus={false} />;
}

describe('useGameSaveBridge', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let toGame: unknown[];
  let container: HTMLDivElement;
  let root: Root | null;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    toGame = [];
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = null;
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  function mount(slug: string | null = 'crypt-delver') {
    root = createRoot(container);
    act(() => root!.render(<Harness slug={slug ?? undefined} />));
    const iframe = container.querySelector('iframe') as HTMLIFrameElement;
    const gameWindow = iframe.contentWindow as Window;
    // Record what the shell posts down into the game.
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: unknown) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);

    const fromGame = (payload: Record<string, unknown>) => {
      window.dispatchEvent(documentMessage('message', { data: frame(payload), source: gameWindow, origin: 'null' }));
    };
    return { fromGame, gameWindow };
  }

  /** Polls until `check` stops throwing — the bridge answers across several microtasks. */
  async function waitFor(check: () => void, attempts = 50) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        check();
        return;
      } catch (error) {
        if (attempt === attempts - 1) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    }
  }

  function jsonResponse(body: unknown, status = 200) {
    return { ok: status < 400, status, json: async () => body } as Response;
  }

  it('answers a hello with the player’s save', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: '{"level":5}', version: 1, updatedAt: 'now' }));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true, data: '{"level":5}', version: 1 });
  });

  it('offers a device slot when the player is signed out', async () => {
    // 401 is an ordinary state: the save lives in this browser instead.
    fetchMock.mockResolvedValue(jsonResponse({ error: 'authentication required' }, 401));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true, data: null });
  });

  it('reports no slot when the read fails outright, rather than guessing', async () => {
    // Claiming an empty slot after a failed read would invite the game to overwrite a
    // save we merely could not fetch.
    fetchMock.mockRejectedValue(new Error('network down'));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: false });
  });

  it('stops answering once the game navigates its own frame away', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: '{"level":5}', version: 1, updatedAt: 'now' }));
    root = createRoot(container);
    const render = (html: string) => act(() => root!.render(<FrameHarness html={html} />));
    render('<!doctype html><p>one</p>');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const iframe = container.querySelector('iframe') as HTMLIFrameElement;
    const gameWindow = iframe.contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: unknown) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);
    const hello = () =>
      window.dispatchEvent(
        documentMessage('message', {
          data: frame({ t: 'save:hello', version: 1 }),
          source: gameWindow,
          origin: 'null',
        }),
      );

    act(() => iframe.dispatchEvent(new Event('load')));
    act(() => iframe.dispatchEvent(new Event('load')));
    hello();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toGame).toHaveLength(0);
  });

  it('drops a pending save read when the frame loads another document first', async () => {
    let resolveRead: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (resolveRead = resolve)));
    root = createRoot(container);
    act(() => root!.render(<FrameHarness html="<!doctype html><p>one</p>" />));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const iframe = container.querySelector('iframe') as HTMLIFrameElement;
    const gameWindow = iframe.contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: unknown) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);
    const data = frame({ t: 'save:hello', version: 1 });
    act(() => window.dispatchEvent(documentMessage('message', { data, source: gameWindow, origin: 'null' })));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    act(() => root!.render(<FrameHarness html="<!doctype html><p>two</p>" />));
    expect(container.querySelector('iframe')).toBe(iframe);
    resolveRead(jsonResponse({ data: '{"level":5}', version: 1, updatedAt: 'now' }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(toGame).toHaveLength(0);
  });

  it('answers a pre-load hello from new host content after a flagged navigation', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: '{"level":5}', version: 1, updatedAt: 'now' }));
    root = createRoot(container);
    act(() => root!.render(<FrameHarness html="<!doctype html><p>one</p>" />));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const flagged = container.querySelector('iframe') as HTMLIFrameElement;
    act(() => flagged.dispatchEvent(new Event('load')));
    act(() => flagged.dispatchEvent(new Event('load')));

    act(() => root!.render(<FrameHarness html="<!doctype html><p>two</p>" />));
    const fresh = container.querySelector('iframe') as HTMLIFrameElement;
    expect(fresh).not.toBe(flagged);
    const gameWindow = fresh.contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: unknown) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);
    const data = frame({ t: 'save:hello', version: 1 });
    window.dispatchEvent(documentMessage('message', { data, source: gameWindow, origin: 'null' }));
    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true });
  });

  it('writes a save and acknowledges it', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const { fromGame } = mount();

    fromGame({ t: 'save:put', data: '{"level":2}', version: 3 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:ack', ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/games/crypt-delver/save');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ data: '{"level":2}', version: 3 });
    // Without keepalive the last write of a session — the one that matters most — dies
    // with the tab that triggered it.
    expect(init.keepalive).toBe(true);
  });

  it('sends a save past the keepalive quota as an ordinary request', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const { fromGame } = mount();

    fromGame({ t: 'save:put', data: JSON.stringify({ blob: 'x'.repeat(100 * 1024) }), version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:ack', ok: true });
    // A keepalive body over 64 KiB is a network error in every browser.
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(false);
  });

  it('never lets an older write land after a newer one', async () => {
    // The one failure a save system does not get forgiven for. Writes are serialized,
    // so a slow first request cannot be overtaken by a fast second.
    const resolvers: Array<() => void> = [];
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => resolvers.push(() => resolve(jsonResponse({ ok: true })))),
    );
    const { fromGame } = mount();

    fromGame({ t: 'save:put', data: '{"level":1}', version: 1 });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fromGame({ t: 'save:put', data: '{"level":2}', version: 1 });
    fromGame({ t: 'save:put', data: '{"level":3}', version: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolvers[0]();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    // Only the newest queued value is sent — level 2 was superseded before it left.
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).data).toBe('{"level":3}');
  });

  it('sends an explicit version 0 rather than substituting one', async () => {
    // 0 is a valid version the API accepts, and it is falsy — the shape of bug that
    // rewrites a value the game stated plainly and shows up much later as version skew.
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 5 });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fromGame({ t: 'save:put', data: '{"level":1}', version: 0 });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).version).toBe(0);
  });

  it('finishes draining after unmount instead of racing the queued write', async () => {
    // Exiting the player mid-write is ordinary. If the drain stopped here and cleanup
    // fired the queued value as a second parallel request, it could land before the one
    // already in flight — the out-of-order write this serialization exists to prevent.
    const resolvers: Array<() => void> = [];
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => resolvers.push(() => resolve(jsonResponse({ ok: true })))),
    );
    const { fromGame } = mount();

    fromGame({ t: 'save:put', data: '{"level":1}', version: 1 });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fromGame({ t: 'save:put', data: '{"level":2}', version: 1 });

    act(() => root!.unmount());
    root = null;
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolvers[0]();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).data).toBe('{"level":2}');
    // Exactly two: the queued value went out once, in order — not also from cleanup.
    resolvers[1]?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a failed write without throwing at the game', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'nope' }, 500));
    const { fromGame } = mount();

    fromGame({ t: 'save:put', data: '{"level":2}', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:ack', ok: false });
  });

  it('answers an explicit load with the current stored value', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: '{"deepest":4}', version: 1, updatedAt: 'now' }));
    const { fromGame } = mount();

    fromGame({ t: 'save:load' });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true, data: '{"deepest":4}' });
  });

  it('tells the game an unpublished slot is not worth retrying', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'game not found' }, 404));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    // The distinction that keeps a game from polling a missing slot forever.
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: false, retryable: false });
  });

  it('marks a read that failed as worth one more try', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const { fromGame } = mount();

    fromGame({ t: 'save:hello', version: 1 });

    await waitFor(() => expect(toGame).toHaveLength(1));
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: false, retryable: true });
  });

  it('deletes on clear', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    const { fromGame } = mount();

    fromGame({ t: 'save:clear' });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });

  it('ignores traffic from any window that is not the game frame', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    mount();

    // A second frame on the page posting well-formed save traffic must not be able to
    // read or write the player's save for the game actually on stage.
    const impostor = document.createElement('iframe');
    document.body.appendChild(impostor);
    window.dispatchEvent(
      documentMessage('message', {
        data: frame({ t: 'save:put', data: '{"hacked":true}', version: 1 }),
        source: impostor.contentWindow,
        origin: 'null',
      }),
    );

    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays completely quiet for a game that never asks', async () => {
    mount();
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toGame).toHaveLength(0);
  });

  it('does nothing at all without a published slug', async () => {
    const { fromGame } = mount(null);
    fromGame({ t: 'save:hello', version: 1 });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
