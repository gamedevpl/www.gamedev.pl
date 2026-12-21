// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GamePage } from './GamePage.js';
import { fetchGamePage, type GamePage as Page } from './gamePageApi.js';
import { watchLandingShell } from './useLandingRefresh.js';
import { SHELL_UPDATED_EVENT } from './shellUpdate.js';
import i18n from './i18n/index.js';

vi.mock('./gamePageApi.js', () => ({ fetchGamePage: vi.fn() }));
vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({ user: { uid: 'g:owner', handle: 'owner' }, publicPlaySlugs: [] }),
}));
vi.mock('./AuthModal.js', () => ({ AuthModal: () => null }));

const slug = 'cozycraft';
const version = 'a'.repeat(64);
const next = 'b'.repeat(64);
function metadata(hash = version, storeUrls?: Record<string, string>) {
  return {
    entry: { slug, title: 'Cozycraft', creatorHandle: 'owner', controls: '' },
    landing: { version: hash, storeUrls },
  } as Page;
}
const read = vi.mocked(fetchGamePage);
let container: HTMLDivElement;
let root: Root;
const frame = () => container.querySelector('iframe')!;
async function render(paused = false) {
  await act(async () => {
    root.render(<GamePage handle="games" slug={slug} pauseLandingUpdates={paused} onNavigate={vi.fn()} />);
  });
}
async function wake() {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await i18n.changeLanguage('en');
  vi.useFakeTimers();
  read.mockReset().mockResolvedValue(metadata());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  history.replaceState(null, '', '/');
  sessionStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the existing iframe on failure or equal metadata and swaps only a changed publication', async () => {
  await render();
  const first = frame();
  expect(first.src).toContain(version);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockRejectedValueOnce(Error('offline'));
  await wake();
  await wake();
  expect(frame()).toBe(first);
  read.mockResolvedValue(metadata(next));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(frame()).not.toBe(first);
  expect(frame().src).toContain(next);
});

it('reconnects the store bridge after a launch without a new HTML hash', async () => {
  await render();
  const first = frame();
  read.mockResolvedValue(metadata(version, { steam: 'https://store.steampowered.com/app/123/' }));
  await act(async () => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(frame()).not.toBe(first);
  expect(frame().src).toContain(version);
});

it('cancels a late result while playing, resumes once and leaves background tabs idle', async () => {
  await render();
  const first = frame();
  let resolve!: (p: Page) => void;
  read.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await wake();
  await wake();
  expect(read).toHaveBeenCalledTimes(2);
  await render(true);
  expect(read.mock.calls[1]?.[1]?.aborted).toBe(true);
  await act(async () => resolve(metadata(next)));
  await wake();
  expect(frame()).toBe(first);
  expect(read).toHaveBeenCalledTimes(2);
  read.mockResolvedValue(metadata(next));
  await render();
  expect(frame().src).toContain(next);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await wake();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(120_000);
  });
  expect(read).toHaveBeenCalledTimes(3);
  hidden.mockReturnValue(false);
  await wake();
  expect(read).toHaveBeenCalledTimes(4);
});

it('never refreshes a Studio preview into a published landing', async () => {
  history.replaceState(null, '', '/games/cozycraft?landing=preview&version=v5');
  await render();
  expect(frame().src).toContain('/preview?version=v5');
  await wake();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(read).toHaveBeenCalledTimes(1);
});

it('asks the controlling worker before reloading, once per stale entry and revision', () => {
  const script = document.createElement('script');
  script.type = 'module';
  script.src = '/assets/index-old.js';
  document.head.appendChild(script);
  const controller = { postMessage: vi.fn() };
  const workers = Object.assign(new EventTarget(), { controller });
  Object.defineProperty(navigator, 'serviceWorker', { value: workers, configurable: true });
  const reload = vi.fn();
  const watcher = watchLandingShell(reload)!;
  function message(current: boolean, source: object = controller, revision = 'new') {
    const event = new MessageEvent('message', { data: { type: 'landing-shell', current, revision } });
    Object.defineProperty(event, 'source', { value: source });
    workers.dispatchEvent(event);
  }
  try {
    expect(controller.postMessage).toHaveBeenCalledWith({ type: 'check-landing-shell', entry: '/assets/index-old.js' });
    window.dispatchEvent(new Event(SHELL_UPDATED_EVENT));
    workers.dispatchEvent(new Event('controllerchange'));
    expect(controller.postMessage).toHaveBeenCalledTimes(3);
    message(true);
    message(false, {});
    expect(reload).not.toHaveBeenCalled();
    message(false);
    message(false);
    expect(reload).toHaveBeenCalledTimes(1);
    watcher.dispose();
    message(false, controller, 'newer');
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    watcher.dispose();
    script.remove();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
});
