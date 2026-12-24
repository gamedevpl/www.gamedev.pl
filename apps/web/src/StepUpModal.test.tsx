// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { withStepUp } from './stepUpApi.js';
import { StepUpHost, StepUpPanel } from './StepUpModal.js';

const logout = vi.fn(async () => undefined);
vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({ appleSignIn: false, signInWithAppleToken: vi.fn(), logout }),
}));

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

  it('replaces an expired challenge when the code is sent late', async () => {
    await act(async () => root.render(createElement(StepUpHost)));
    const sends: string[] = [];
    let challenges = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/challenge')) {
        challenges += 1;
        return json(200, { challengeId: `c${challenges}`, expiresAt: '', methods: ['email_otp'], providerNonce: 'n' });
      }
      const id = JSON.parse(String(init?.body)).challengeId as string;
      sends.push(id);
      return id === 'c1'
        ? json(400, { error: 'challenge_invalid' })
        : json(200, { sentTo: 'a***@e***.pl', expiresAt: '' });
    });
    const pending = withStepUp(async () => json(403, { ...required, methods: ['email_otp'] }));
    await flush();
    await act(async () => {
      (document.querySelector('[data-testid="step-up-email"]') as HTMLButtonElement).click();
    });
    await flush();
    expect(sends).toEqual(['c1', 'c2']);
    expect(document.querySelector('[data-testid="step-up-code"]')).not.toBeNull();
    await act(async () => {
      (document.querySelector('.modal-close-btn') as HTMLButtonElement).click();
    });
    expect(await pending).toMatchObject({ status: 403 });
  });

  it('confirms with an emailed code', async () => {
    await act(async () => root.render(createElement(StepUpHost)));
    const calls: string[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.endsWith('/challenge')) {
        return json(200, {
          challengeId: 'c1',
          expiresAt: '',
          methods: ['email_otp'],
          providerNonce: 'n',
          email: 'a***@e***.pl',
        });
      }
      if (url.endsWith('/email-code')) return json(200, { sentTo: 'a***@e***.pl', expiresAt: '' });
      expect(JSON.parse(String(init?.body))).toMatchObject({ method: 'email_otp', proof: { code: '123456' } });
      return json(200, { grant: 'g'.repeat(43), action: 'game.transfer', resource: 'sky', expiresAt: '' });
    });
    const run = vi.fn(async (headers: Record<string, string>) =>
      headers['X-Step-Up'] ? json(200, { ok: true }) : json(403, { ...required, methods: ['email_otp'] }),
    );
    const result = withStepUp(run);
    await flush();
    await act(async () => {
      (document.querySelector('[data-testid="step-up-email"]') as HTMLButtonElement).click();
    });
    await flush();
    const input = document.querySelector('[data-testid="step-up-code"]') as HTMLInputElement;
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '123456');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (input.form as HTMLFormElement).requestSubmit();
    });
    expect((await result).status).toBe(200);
    expect(calls.some((url) => url.endsWith('/email-code'))).toBe(true);
  });
});

describe('step-up page for the app', () => {
  it('sends the app account hint and offers sign-out on a mismatch', async () => {
    fetchMock.mockResolvedValue(json(409, { error: 'account_mismatch' }));
    await act(async () =>
      root.render(
        createElement(StepUpPanel, {
          action: 'game.delete',
          resource: 'sky',
          accountHint: 'abcdefghijklmnopqrstuv',
          onGrant: vi.fn(),
        }),
      ),
    );
    await flush();
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(body).toEqual({ action: 'game.delete', resource: 'sky', accountHint: 'abcdefghijklmnopqrstuv' });
    const panel = container.querySelector('[data-testid="step-up-other-account"]');
    expect(panel?.textContent).toContain('different account');
    await act(async () => panel?.querySelector('button')?.click());
    expect(logout).toHaveBeenCalled();
  });
});
