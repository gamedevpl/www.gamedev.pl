// @vitest-environment jsdom
import { documentMessage } from './test-utils/frameMessage.js';

import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameSaveBridge } from './gameSave.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';

function Harness() {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  useGameSaveBridge(frameRef, 'crypt-delver');
  return <iframe ref={frameRef} title="game" />;
}

describe('useGameSaveBridge for a signed-out player', () => {
  let root: Root | null = null;
  let container: HTMLDivElement;
  let toGame: Array<Record<string, unknown>>;
  const fetchMock = vi.fn();

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    toGame = [];
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) } as Response);
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    container.remove();
    vi.restoreAllMocks();
  });

  function mount() {
    if (root) act(() => root!.unmount());
    toGame = [];
    root = createRoot(container);
    act(() => root!.render(<Harness />));
    const gameWindow = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: Record<string, unknown>) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);
    return (payload: Record<string, unknown>) =>
      window.dispatchEvent(
        documentMessage('message', {
          data: { ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION, ...payload },
          source: gameWindow,
          origin: 'null',
        }),
      );
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
  }

  it('keeps the save in this browser across a reload, and never writes to the API', async () => {
    let fromGame = mount();
    fromGame({ t: 'save:hello', version: 2 });
    await settle();
    fromGame({ t: 'save:put', data: '{"stamps":["japan"]}', version: 2 });
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });

    fromGame = mount();
    fromGame({ t: 'save:hello', version: 2 });
    await settle();
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true, data: '{"stamps":["japan"]}', version: 2 });
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  });

  it('clears the device slot on save:clear', async () => {
    window.localStorage.setItem('gdp.save.crypt-delver', JSON.stringify({ data: '{"a":1}', version: 1 }));
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 1 });
    await settle();
    expect(toGame[0]).toMatchObject({ data: '{"a":1}' });
    fromGame({ t: 'save:clear' });
    await settle();
    expect(window.localStorage.getItem('gdp.save.crypt-delver')).toBeNull();
  });

  it('hands a device save to an empty account slot after sign-in', async () => {
    window.localStorage.setItem('gdp.save.crypt-delver', JSON.stringify({ data: '{"guest":1}', version: 3 }));
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: null, version: 0 }) } as Response);
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject({ t: 'save:state', available: true, data: '{"guest":1}', version: 3 });
  });

  const guestSlot = 'gdp.save.crypt-delver';
  const guest = { data: '{"guest":1}', version: 3 };
  const write = { t: 'save:put', data: '{"progress":2}', version: 3 };
  const clear = { t: 'save:clear' };

  function mockAccount(data: string | null) {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method ? new Response(null, { status: 204 }) : Response.json({ data, version: data === null ? 0 : 3 }),
    );
  }

  it.each([
    ['PUT', write],
    ['DELETE', clear],
  ] as const)('keeps a distinct guest save after an account %s and sign-out', async (method, message) => {
    window.localStorage.setItem(guestSlot, JSON.stringify(guest));
    mockAccount('{"acct":1}');
    let fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject({ data: '{"acct":1}' });
    fromGame(message);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    expect(fetchMock.mock.calls.at(-1)?.[1]).toMatchObject({ method });

    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject({ t: 'save:state', ...guest });
  });

  it('ignores a late empty account response after a newer load found account progress', async () => {
    window.localStorage.setItem(guestSlot, JSON.stringify(guest));
    mockAccount('{"acct":1}');
    let finish!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    fromGame({ t: 'save:load' });
    await settle();
    expect(toGame[0]).toMatchObject({ data: '{"acct":1}' });

    finish(Response.json({ data: null, version: 0 }));
    await settle();
    fromGame(write);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    expect(window.localStorage.getItem(guestSlot)).toBe(JSON.stringify(guest));
    expect(toGame).toHaveLength(2);
  });

  it('retires the adopted guest save only after a successful account PUT', async () => {
    window.localStorage.setItem(guestSlot, JSON.stringify(guest));
    mockAccount(null);
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject(guest);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fromGame(write);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: false });
    expect(window.localStorage.getItem(guestSlot)).toBe(JSON.stringify(guest));

    fromGame(write);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    expect(window.localStorage.getItem(guestSlot)).toBeNull();
  });

  it('preserves the guest save when an empty account clears instead of adopting it', async () => {
    window.localStorage.setItem(guestSlot, JSON.stringify(guest));
    mockAccount(null);
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject(guest);
    fromGame(clear);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    fromGame(write);
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    expect(window.localStorage.getItem(guestSlot)).toBe(JSON.stringify(guest));
  });

  it('preserves a newer browser save written while migration is in flight', async () => {
    window.localStorage.setItem(guestSlot, JSON.stringify(guest));
    mockAccount(null);
    const fromGame = mount();
    fromGame({ t: 'save:hello', version: 3 });
    await settle();
    expect(toGame[0]).toMatchObject(guest);
    let finish!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    fromGame(write);
    expect(fetchMock.mock.calls.at(-1)?.[1]).toMatchObject({ method: 'PUT' });
    const newerGuest = JSON.stringify({ data: '{"guest":2}', version: 3 });
    window.localStorage.setItem(guestSlot, newerGuest);
    finish(new Response(null, { status: 204 }));
    await settle();
    expect(toGame.at(-1)).toMatchObject({ t: 'save:ack', ok: true });
    expect(window.localStorage.getItem(guestSlot)).toBe(newerGuest);
  });
});
