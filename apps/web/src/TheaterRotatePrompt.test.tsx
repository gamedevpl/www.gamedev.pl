// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { TheaterRotatePrompt } from './TheaterRotatePrompt.js';

describe('TheaterRotatePrompt', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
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

  it('shows frosted landscape card with optional portrait dismiss', async () => {
    const onLock = vi.fn();
    const onDismiss = vi.fn();
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <TheaterRotatePrompt
          rotateHint
          effectiveOrientation="landscape"
          canLock
          onLock={onLock}
          onDismiss={onDismiss}
        />,
      );
    });

    expect(container.querySelector('.theater-rotate-card')).not.toBeNull();
    const lockBtn = container.querySelector<HTMLButtonElement>('button.theater-rotate-hint.is-action');
    expect(lockBtn).not.toBeNull();

    const dismiss = container.querySelector<HTMLButtonElement>('.theater-rotate-dismiss');
    expect(dismiss?.textContent).toContain('Play in portrait anyway');
    await act(async () => {
      dismiss?.click();
    });
    expect(container.querySelector('.theater-rotate-card')).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onLock).not.toHaveBeenCalled();
  });
});
