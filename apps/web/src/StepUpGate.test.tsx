// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { StepUpGate } from './StepUpGate.js';
import { withStepUp } from './stepUpApi.js';

describe('StepUpGate', () => {
  it('hosts the step-up dialog for any route it wraps', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.history.replaceState(null, '', '/connect');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ challengeId: 'c1', expiresAt: '', methods: ['google'], providerNonce: 'n' })),
    );
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(StepUpGate, null, createElement('p', null, 'connect page'))));
    expect(host.textContent).toContain('connect page');
    void withStepUp(async () =>
      Response.json(
        { error: 'step_up_required', action: 'passkey.add', resource: 'account', methods: ['google'] },
        { status: 403 },
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector('[data-testid="step-up-modal"]')).not.toBeNull();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
});
