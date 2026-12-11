// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { AuthProvider } from './AuthContext.js';
import i18n from './i18n/index.js';

// Closed beta: promotional game pages are public; others keep the splash.

function mockApi(publicPlaySlugs: string[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/api/auth/me')) return new Response('{}', { status: 401 });
    if (url.endsWith('/api/health')) {
      return new Response(JSON.stringify({ status: 'ok', provider: 'mock', privateBeta: true, publicPlaySlugs }));
    }
    return new Response(JSON.stringify({}), { status: 404 });
  });
}

async function renderAt(path: string) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  window.history.pushState(null, '', path);
  const container = document.createElement('div');
  document.body.appendChild(container);
  await act(async () => {
    createRoot(container).render(createElement(AuthProvider, null, createElement(App)));
  });
  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

const pageFetched = () =>
  vi.mocked(globalThis.fetch).mock.calls.some((call) => String(call[0]).endsWith('/api/games/airtime/page'));

describe('promotional game page during closed beta', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    window.history.pushState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('opens the game page of a promotional game without a session', async () => {
    mockApi(['airtime']);
    const container = await renderAt('/gtanczyk/airtime');
    expect(container.querySelector('.beta-splash')).toBeNull();
    expect(pageFetched()).toBe(true);
  });

  it('keeps other game pages behind the splash', async () => {
    mockApi(['other-game']);
    const container = await renderAt('/gtanczyk/airtime');
    expect(container.querySelector('.beta-splash')).not.toBeNull();
    expect(pageFetched()).toBe(false);
  });
});
