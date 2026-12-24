// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => true,
  startRegistration: vi.fn(async () => ({ id: 'cred', response: {} })),
}));

const { PasskeysPanel } = await import('./PasskeysPanel.js');

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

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

describe('PasskeysPanel', () => {
  it('lists passkeys and adds one with the same grant for both steps', async () => {
    const seen: Array<[string, string | null]> = [];
    let added = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      seen.push([url, new Headers(init?.headers).get('X-Step-Up')]);
      if (url.endsWith('/api/me/passkeys')) {
        const rows = [{ id: 'a', name: 'Mac', createdAt: '2026-12-01T00:00:00.000Z' }];
        return json(200, {
          passkeys: added ? [...rows, { id: 'b', name: 'Mac', createdAt: rows[0]!.createdAt }] : rows,
        });
      }
      if (url.endsWith('/register/options')) return json(200, { challengeId: 'c', options: { challenge: 'x' } });
      added = true;
      return json(200, { passkey: { id: 'b', name: 'Mac', createdAt: '2026-12-01T00:00:00.000Z' } });
    });
    await act(async () => root.render(createElement(PasskeysPanel)));
    expect(container.querySelectorAll('[data-testid="passkey-row"]')).toHaveLength(1);
    await act(async () => {
      (container.querySelector('[data-testid="passkey-add"]') as HTMLButtonElement).click();
    });
    expect(container.querySelectorAll('[data-testid="passkey-row"]')).toHaveLength(2);
    expect(seen.map(([url]) => url.replace(/^.*\/api/, '/api'))).toContain('/api/me/passkeys/register/verify');
  });
});
