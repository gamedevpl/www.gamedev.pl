// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReleaseStore } from '@gamedevpl/contract';
import './i18n/index.js';
import { GameLanding } from './GameLanding.js';

const store = 'https://apps.apple.com/app/id22222';
const mini = 'https://www.tiktok.com/minis/to8gTQNvLmj';
const storeUrls = { appStore: store };
const markets: ReleaseStore[] = ['appStore', 'steam'];
const onPlay = vi.fn();
let root: Root;
let container: HTMLDivElement;
let frame: HTMLIFrameElement;
let nonce: string;
let port: MessagePort;
let open: ReturnType<typeof vi.spyOn>;

async function post(data: object, source: MessageEventSource | null = frame.contentWindow, ports: MessagePort[] = []) {
  await act(async () => {
    const event = new MessageEvent('message', { data, origin: 'null', source });
    Object.defineProperty(event, 'ports', { value: ports });
    window.dispatchEvent(event);
  });
}

const tap = (message: object, source?: MessageEventSource) =>
  post({ source: 'gamedev-landing', type: 'open', url: store, nonce, ...message }, source);

async function ready() {
  await act(async () => {
    port.postMessage({ source: 'gamedev-landing', type: 'ready' });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function render(covered = false) {
  await act(async () => {
    root.render(
      <GameLanding
        title="Cozycraft"
        slug="cozycraft"
        src="/landing"
        storeUrls={storeUrls}
        markets={markets}
        studioHref={null}
        signedIn={false}
        refreshPaused
        covered={covered}
        onRefresh={vi.fn()}
        fallback={null}
        onPlay={onPlay}
        onPlayTogether={null}
        onNavigate={vi.fn()}
      />,
    );
  });
}

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  open = vi.spyOn(window, 'open').mockReturnValue({ opener: window } as unknown as Window);
  onPlay.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await render();
  frame = container.querySelector('iframe')!;
  await act(async () => frame.dispatchEvent(new Event('load')));
  nonce = frame.getAttribute('src')!.split('=').at(-1)!;
  const channel = new MessageChannel();
  port = channel.port1;
  await post({ source: 'gamedev-landing', type: 'port', nonce }, undefined, [channel.port2]);
});

afterEach(() => {
  act(() => root.unmount());
  port.close();
  container.remove();
  open.mockRestore();
});

it('opens approved links within the tap', async () => {
  await ready();
  await tap({});
  await tap({ url: mini });
  await tap({ type: 'release-alert', store: 'appStore' });
  expect(open.mock.calls.map(([url]: unknown[]) => url)).toEqual([store, mini, store]);
});

it('ignores window messages that are early, foreign or not an approved link', async () => {
  await tap({});
  await ready();
  await tap({ nonce: 'x'.repeat(24) });
  await tap({}, window);
  await tap({ url: 'https://apps.apple.com/app/id33333' });
  await tap({ type: 'play' });
  await tap({ type: 'release-alert', store: 'steam' });
  await tap({ type: 'release-alert', store: 'all' });
  expect(onPlay).not.toHaveBeenCalled();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => frame.dispatchEvent(new Event('load')));
  await tap({});
  expect(open).not.toHaveBeenCalled();
});

it('tells the landing when a game opens over it and when it closes', async () => {
  const covers: unknown[] = [];
  port.onmessage = ({ data }) => data.type === 'cover' && covers.push(data.on);
  await ready();
  for (const covered of [true, true, false]) await render(covered);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(covers).toEqual([true, false]);
});
