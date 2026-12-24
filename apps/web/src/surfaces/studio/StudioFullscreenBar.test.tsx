// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { StudioStage } from './StudioStage.js';
import { FULLSCREEN_BAR_IDLE_MS } from './StudioFullscreenBar.js';

const GAME = '<!doctype html><html><head></head><body><canvas id="game"></canvas></body></html>';
const source = { html: GAME, rawHtml: GAME, origin: { kind: 'staged' as const, at: 0, versionLabel: null } };

let fullscreenElement: Element | null = null;

async function change(element: Element | null) {
  fullscreenElement = element;
  await act(async () => void document.dispatchEvent(new Event('fullscreenchange')));
}

async function mountInFullscreen() {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const onPostureChange = vi.fn();
  await act(async () =>
    createRoot(host).render(
      <StudioStage
        token="tok"
        title="Sky Dodge"
        published={false}
        source={source}
        posture="play"
        onPostureChange={onPostureChange}
        covered={false}
      />,
    ),
  );
  const find = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  await act(async () => find('studio-stage-fullscreen')!.click());
  return { find, onPostureChange };
}

describe('Studio full screen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement });
    HTMLElement.prototype.requestFullscreen = async function (this: HTMLElement) {
      await change(this);
    };
    document.exitFullscreen = () => change(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    fullscreenElement = null;
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(document, 'fullscreenElement');
    Reflect.deleteProperty(document, 'exitFullscreen');
    Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen');
  });

  it('shows only the game, and brings the bar back for a moment on request', async () => {
    const { find } = await mountInFullscreen();
    expect(find('studio-stage-bar')).toBeNull();

    await act(async () => find('studio-fullscreen-reveal')!.click());
    expect(find('studio-stage-exit')).not.toBeNull();
    await act(async () => (document.activeElement as HTMLElement).blur());
    await act(async () => vi.advanceTimersByTime(FULLSCREEN_BAR_IDLE_MS));
    expect(find('studio-stage-bar')).toBeNull();
    expect(find('studio-fullscreen-reveal')).not.toBeNull();
  });

  it('keeps the bar while one of its buttons has focus', async () => {
    const { find } = await mountInFullscreen();
    await act(async () => find('studio-fullscreen-reveal')!.click());
    expect(find('studio-stage-bar')!.contains(document.activeElement)).toBe(true);
    await act(async () => vi.advanceTimersByTime(FULLSCREEN_BAR_IDLE_MS * 2));
    expect(find('studio-stage-bar')).not.toBeNull();
  });

  it('returns to the usual bar after full screen, and Escape there does not end play', async () => {
    const { find, onPostureChange } = await mountInFullscreen();
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onPostureChange).not.toHaveBeenCalled();

    await change(null);
    expect(find('studio-fullscreen-reveal')).toBeNull();
    expect(find('studio-stage-bar')).not.toBeNull();
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onPostureChange).toHaveBeenCalledWith('watch');
  });
});
