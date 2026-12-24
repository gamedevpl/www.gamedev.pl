// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { withStepUp } from './stepUpApi.js';
import { StepUpHost } from './StepUpModal.js';

vi.mock('./AuthContext.js', () => ({ useAuth: () => ({ appleSignIn: false, signInWithAppleToken: vi.fn() }) }));

const required = {
  error: 'step_up_required',
  action: 'game.transfer',
  resource: 'sky',
  methods: ['dev'],
  studioUrl: 'https://www.gamedev.pl/studio/sky',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('step-up dialog', () => {
  it('confirms and retries the original request with the grant', async () => {
    await act(async () => root.render(createElement(StepUpHost)));
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('/api/me/step-up/challenge')) {
        return json(200, { challengeId: 'c1', expiresAt: '', methods: ['dev'], providerNonce: 'n' });
      }
      return json(200, { grant: 'g'.repeat(43), action: 'game.transfer', resource: 'sky', expiresAt: '' });
    });
    const run = vi.fn(async (headers: Record<string, string>) =>
      headers['X-Step-Up'] ? json(200, { ok: true }) : json(403, required),
    );

    const result = withStepUp(run);
    await flush();
    expect(document.querySelector('[data-testid="step-up-modal"]')?.textContent).toContain('Confirm it’s you');
    await act(async () => {
      (document.querySelector('[data-testid="step-up-dev"]') as HTMLButtonElement).click();
    });
    expect((await result).status).toBe(200);
    expect(run).toHaveBeenLastCalledWith({ 'X-Step-Up': 'g'.repeat(43) });
    await flush();
    expect(document.querySelector('[data-testid="step-up-modal"]')).toBeNull();
  });

  it('hands back the refusal when the dialog is closed', async () => {
    await act(async () => root.render(createElement(StepUpHost)));
    fetchMock.mockResolvedValue(json(200, { challengeId: 'c1', expiresAt: '', methods: ['dev'], providerNonce: 'n' }));
    const run = vi.fn(async () => json(403, required));
    const result = withStepUp(run);
    await flush();
    await act(async () => {
      (document.querySelector('.modal-close-btn') as HTMLButtonElement).click();
    });
    expect((await result).status).toBe(403);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not open for a client that cannot confirm', async () => {
    await act(async () => root.render(createElement(StepUpHost)));
    const run = vi.fn(async () => json(403, { ...required, methods: [] }));
    expect((await withStepUp(run)).status).toBe(403);
    expect(document.querySelector('[data-testid="step-up-modal"]')).toBeNull();
  });
});
