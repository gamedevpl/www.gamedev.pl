// @vitest-environment jsdom
import { documentMessage } from './test-utils/frameMessage.js';

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_EXPORT_ARM_MS, FILE_EXPORT_PROMPT_MS } from './fileExport.js';
import { GameFrame } from './GameFrame.js';
import i18n from './i18n/index.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';
import { setVisitSessionForTesting, VisitSession } from './visitTelemetry.js';

const PAGE = 'https://store.steampowered.com/app/123456/';
const envelope = { ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION };
const PENDING = { ...envelope, t: 'link:open-pending', id: 3 };
const OPENED = { ...envelope, t: 'link:opened', ok: true, id: 3 };
const REFUSED = { ...envelope, t: 'link:opened', ok: false, id: 3 };

describe('store link prompt', () => {
  let toGame: unknown[];
  let steps: string[];
  let open: ReturnType<typeof vi.fn>;
  let container: HTMLDivElement;
  let root: Root;
  let gameWindow: Window;
  let now: number;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    vi.useFakeTimers();
    toGame = [];
    steps = [];
    now = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    open = vi.fn(() => null);
    vi.stubGlobal('open', open);
    const session = new VisitSession('visit-1', 0, async () => {});
    vi.spyOn(session, 'record').mockImplementation((event) => {
      if (event.type === 'game_link_step') steps.push(event.step);
      return true;
    });
    setVisitSessionForTesting(session);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<GameFrame title="game" html="<!doctype html><p>game</p>" autoFocus={false} />));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    gameWindow = container.querySelector('iframe')!.contentWindow as Window;
    vi.spyOn(gameWindow, 'postMessage').mockImplementation(((message: unknown) => {
      toGame.push(message);
    }) as typeof gameWindow.postMessage);
  });

  afterEach(async () => {
    act(() => root.unmount());
    container.remove();
    setVisitSessionForTesting(null);
    await i18n.changeLanguage('en');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function ask(payload: Record<string, unknown> = {}, source: Window | null = gameWindow) {
    const data = { ...envelope, t: 'link:open', id: 3, url: PAGE, ...payload };
    act(() => {
      window.dispatchEvent(documentMessage('message', { data, source, origin: 'null' }));
    });
  }
  const card = () => document.querySelector('.image-export-prompt');
  const button = (name: 'save' | 'dismiss') =>
    document.querySelector<HTMLButtonElement>(`.image-export-prompt__${name}`)!;
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('names the store and opens nothing by itself', () => {
    ask({ title: 'Free prizes', url: `${PAGE}Free_prizes/` });

    expect(card()?.textContent).toBe('This game wants to open its page on Steam, in a new tab.Open SteamNot now');
    expect(toGame).toEqual([PENDING]);
    advance(FILE_EXPORT_PROMPT_MS - 1);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the rebuilt address from the click, cut off from the site', () => {
    ask({ url: `${PAGE}Some_Game/?utm_source=demo&save=secret` });
    expect(button('save').disabled).toBe(true);
    act(() => button('save').click());
    expect(open).not.toHaveBeenCalled();

    advance(FILE_EXPORT_ARM_MS);
    act(() => button('save').click());

    expect(open.mock.calls).toEqual([[`${PAGE}?utm_source=demo`, '_blank', 'noopener,noreferrer']]);
    expect(toGame).toEqual([PENDING, OPENED]);
    expect(card()).toBeNull();
    expect(steps).toEqual(['requested', 'opened']);
  });

  it('opens nothing when the player declines or does not answer', () => {
    ask();
    act(() => button('dismiss').click());
    now += 5000;
    ask();
    advance(FILE_EXPORT_PROMPT_MS);

    expect(card()).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(toGame).toEqual([PENDING, REFUSED, PENDING, REFUSED]);
    expect(steps).toEqual(['requested', 'dismissed']);
  });

  it.each([{ url: 'https://evil.example/app/1/' }, { url: 'javascript:alert(1)' }, { url: undefined }])(
    'refuses %o without a prompt',
    (payload) => {
      ask(payload);
      expect(card()).toBeNull();
      expect(toGame).toEqual([REFUSED]);
      expect(steps).toEqual(['rejected']);
    },
  );

  it('ignores other windows and never stacks on another prompt', () => {
    ask({}, window);
    expect(card()).toBeNull();
    expect(toGame).toEqual([]);

    ask();
    now += 5000;
    ask({ t: 'image:export', id: 4, name: 'x', data: 'data:image/png;base64,iVBORw0KGgoAAAAN' });
    expect(document.querySelectorAll('.image-export-prompt')).toHaveLength(1);
    expect(toGame).toEqual([PENDING, { ...envelope, t: 'image:exported', ok: false, id: 4 }]);
  });

  it('speaks Polish', async () => {
    await act(async () => {
      await i18n.changeLanguage('pl');
    });
    ask();
    expect(card()?.textContent).toBe('Ta gra chce otworzyć swoją stronę w nowej karcie: Steam.Otwórz SteamNie teraz');
  });
});
