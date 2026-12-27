// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { AuthProvider } from './AuthContext.js';
import type { CatalogEntry } from './catalog.js';
import i18n from './i18n/index.js';

async function flushEffects() {
  await Promise.resolve();
  await Promise.resolve();
}

const catalogEntry: CatalogEntry = {
  slug: 'sky-dodge',
  title: 'Sky Dodge',
  genre: 'Arcade',
  controls: 'Arrow keys',
  status: 'published',
  media: null,
  multiplayer: null,
  saves: null,
  world: null,
  sensing: null,
  editor: 'content',
  orientation: 'any',
  touch: null,
  submittedBy: 'nightshift',
  creatorHandle: 'nightshift',
};

const partyCatalogEntry: CatalogEntry = {
  ...catalogEntry,
  multiplayer: { mode: 'controllers', minPlayers: 2, maxPlayers: 4 },
};

function mockApi(
  options: { entry?: CatalogEntry; signedIn?: boolean; partySessionStatus?: number; landing?: boolean } = {},
) {
  const entry = options.entry ?? catalogEntry;
  const signedIn = options.signedIn ?? true;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/auth/me')) {
      return signedIn
        ? new Response(JSON.stringify({ user: { uid: 'creator-1', tier: 'beta' } }))
        : new Response(JSON.stringify({ user: null }), { status: 401 });
    }
    if (url.endsWith('/api/health')) {
      return new Response(JSON.stringify({ status: 'ok', provider: 'mock', privateBeta: false }));
    }
    if (url.endsWith('/api/catalog')) {
      return new Response(JSON.stringify([entry, { ...catalogEntry, slug: 'pixel-dodge', title: 'Pixel Dodge' }]));
    }
    if (url.endsWith(`/api/games/${entry.slug}/page`)) {
      return new Response(
        JSON.stringify({
          entry,
          creator: {
            handle: 'nightshift',
            profileName: 'Night Shift',
            bio: '',
            avatarUrl: null,
            profileCreatedAt: '2026-07-01T00:00:00.000Z',
          },
          platformAuthored: false,
          description: 'Dodge the sky.',
          landing: options.landing ? { version: 'a'.repeat(64) } : undefined,
        }),
      );
    }
    if (url.endsWith('/api/mp/sessions') && init?.method === 'POST') {
      return options.partySessionStatus && options.partySessionStatus !== 200
        ? new Response(JSON.stringify({ error: 'lobby is full' }), { status: options.partySessionStatus })
        : new Response(
            JSON.stringify({
              code: 'ABCD',
              hostToken: 'h1',
              joinToken: 'j1',
              joinPath: '/join/ABCD',
              maxPlayers: 4,
              expiresAt: Date.now() + 60_000,
            }),
          );
    }
    if (url.endsWith(`/api/games/${entry.slug}`)) {
      return new Response(JSON.stringify({ slug: entry.slug, title: entry.title, html: '<!doctype html><canvas>' }));
    }
    return new Response(JSON.stringify({}), { status: 404 });
  });
}

async function renderApp() {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(AuthProvider, null, createElement(App)));
    await flushEffects();
  });
  await act(async () => {
    await flushEffects();
    await flushEffects();
  });
  return { container, root };
}

describe('theater from the public game page', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.body.className = '';
    localStorage.clear();
    window.history.pushState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('keeps one load when a landing replaces the creator handle with /games', async () => {
    mockApi({ landing: true });
    window.history.pushState(null, '', '/nightshift/sky-dodge');
    const { container, root } = await renderApp();
    expect(window.location.pathname).toBe('/games/sky-dodge');
    const pageRequests = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([url]) => String(url).endsWith('/api/games/sky-dodge/page'));
    expect(pageRequests).toHaveLength(1);
    expect(container.querySelector('.game-landing--pending')).not.toBeNull();
    expect(container.querySelector('.game-page-loading')).not.toBeNull();
    expect(container.querySelector('.app-loading-screen__logo')).toBeNull();
    expect(container.querySelector('.game-page')).toBeNull();
    await act(async () => root.unmount());
  });

  it('opens the theater on the same route and keeps suggestions on the game page', async () => {
    mockApi();
    window.history.pushState(null, '', '/nightshift/sky-dodge');
    const { container, root } = await renderApp();

    expect(container.querySelector('.game-page-more')?.textContent).toContain('Pixel Dodge');
    const play = container.querySelector<HTMLButtonElement>('.game-page-actions .primary-btn');
    expect(play).not.toBeNull();
    await act(async () => {
      play?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushEffects();
    });

    expect(document.body.classList.contains('player-open')).toBe(true);
    expect(container.querySelector('.exit-btn')).not.toBeNull();
    expect(window.location.pathname).toBe('/nightshift/sky-dodge');
    await act(async () => container.querySelector<HTMLButtonElement>('.theater-more-btn')!.click());
    const bar = container.querySelector('.game-theater-bar')!;
    expect(bar.querySelector('.theater-more.is-open')).not.toBeNull();
    expect(bar.textContent).not.toMatch(/Next game|Pixel Dodge/);

    await act(async () => {
      root.unmount();
    });
  });

  it('opens the sign-in modal for Play Together when signed out', async () => {
    mockApi({ entry: partyCatalogEntry, signedIn: false });
    window.history.pushState(null, '', '/nightshift/sky-dodge');
    const { container, root } = await renderApp();

    expect(document.querySelector('.auth-modal-card')).toBeNull();
    const party = container.querySelector<HTMLButtonElement>('.party-btn');
    expect(party).not.toBeNull();
    await act(async () => {
      party?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushEffects();
    });

    // AuthModal portals to document.body, not into `container`.
    expect(document.querySelector('.auth-modal-card')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it('shows the party error when opening a lobby fails', async () => {
    mockApi({ entry: partyCatalogEntry, partySessionStatus: 500 });
    window.history.pushState(null, '', '/nightshift/sky-dodge');
    const { container, root } = await renderApp();

    const party = container.querySelector<HTMLButtonElement>('.party-btn');
    expect(party).not.toBeNull();
    await act(async () => {
      party?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushEffects();
      await flushEffects();
    });

    expect(container.querySelector('.party-error')?.textContent).toBe('lobby is full');

    await act(async () => {
      root.unmount();
    });
  });
});
