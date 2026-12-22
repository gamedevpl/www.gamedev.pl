// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../i18n/index.js';
import { StudioProjectRail } from './StudioProjectRail.js';
import { useStudioRail } from './useStudioRail.js';

function Harness() {
  return createElement(StudioProjectRail, {
    rail: useStudioRail(),
    inboxes: null,
    renderShelf: (railAction) => railAction,
  });
}

describe('StudioProjectRail', () => {
  let host: HTMLDivElement;
  let root: Root;
  const find = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const width = () => find('studio-rail-splitter')?.getAttribute('aria-valuenow');
  const render = () => act(async () => root.render(createElement(Harness)));
  const drag = (clientX: number) =>
    act(async () => {
      find('studio-rail-splitter')?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('pointermove', { clientX }));
      window.dispatchEvent(new MouseEvent('pointerup'));
    });

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('resizes within limits, by pointer and keyboard, and resets on double click', async () => {
    await render();
    await drag(320);
    expect(width()).toBe('320');
    await drag(900);
    expect(width()).toBe('420');
    await act(async () => {
      find('studio-rail-splitter')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(width()).toBe('396');
    await act(async () => {
      find('studio-rail-splitter')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(width()).toBe('240');
  });

  it('snaps shut when dragged small and remembers width and state across mounts', async () => {
    await render();
    await drag(320);
    await drag(60);
    expect(find('studio-rail-strip')).not.toBeNull();
    expect(document.body.classList.contains('studio-resizing')).toBe(false);

    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(find('studio-rail-strip')).not.toBeNull();
    await act(async () => find('studio-rail-toggle')?.click());
    expect(width()).toBe('320');
  });
});
