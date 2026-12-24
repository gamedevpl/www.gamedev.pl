// @vitest-environment jsdom

import { act, createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { useModalFocusTrap } from './useModalFocusTrap.js';

function Settings() {
  const ref = useRef<HTMLDivElement>(null);
  useModalFocusTrap(true, ref, () => undefined);
  return createElement('div', { ref }, createElement('button', { id: 'settings-btn' }, 'settings'));
}

describe('useModalFocusTrap', () => {
  it('yields to a step-up confirmation opened on top', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom lays nothing out; make buttons count as visible.
    Object.defineProperty(HTMLElement.prototype, 'getClientRects', { configurable: true, value: () => [{}] });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(Settings)));
    const stepUp = document.createElement('div');
    stepUp.setAttribute('data-step-up', '');
    const confirm = document.createElement('button');
    stepUp.append(confirm);
    document.body.append(stepUp);
    confirm.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    stepUp.removeAttribute('data-step-up');
    const again = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(true);
    await act(async () => root.unmount());
    stepUp.remove();
    host.remove();
  });
});
