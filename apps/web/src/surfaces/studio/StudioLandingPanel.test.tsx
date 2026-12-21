// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameLandingStatus } from '@gamedevpl/contract';
import i18n from '../../i18n/index.js';

import { StudioLandingPanel } from './StudioLandingPanel.js';

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  await i18n.changeLanguage('en');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function show(status: GameLandingStatus, live = true) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(status), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const onNavigate = vi.fn();
  await act(async () => {
    root.render(createElement(StudioLandingPanel, { slug: 'neon-courier', live, onNavigate }));
  });
  await act(async () => {
    await Promise.resolve();
  });
  return { fetchMock, onNavigate };
}

describe('Studio landing pane', () => {
  it('saves one changed store without launching and leaves other stores intact', async () => {
    const initial = { mode: 'upcoming', revision: 2, url: null, proposal: null } as const;
    const { fetchMock } = await show({
      allowed: true,
      published: true,
      latest: null,
      pagePath: '/games/neon-courier',
      canManageStores: true,
      listings: { steam: initial, epic: initial },
      releaseCounts: { steam: 1 },
    });
    const [steam, epic] = host.querySelectorAll('details');
    expect(steam!.querySelector<HTMLInputElement>('input[value=hidden]')?.disabled).toBe(true);
    await act(async () => epic!.querySelector<HTMLInputElement>('input[value=hidden]')!.click());
    fetchMock.mockResolvedValueOnce(Response.json({ ...initial, revision: 3, mode: 'hidden' }));
    await act(async () => epic!.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/games/neon-courier/landing/stores',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ store: 'epic', mode: 'hidden', url: null, revision: 2 }),
      }),
    );
    expect(epic!.querySelector('summary')!.textContent).toContain('Hidden');
    expect(steam!.querySelector('summary')!.textContent).toContain('Coming soon');
  });
  it('previews the newest build landing and opens it at the game address', async () => {
    const { fetchMock, onNavigate } = await show({
      allowed: true,
      published: false,
      latest: { version: 'v9', createdAt: '2026-12-19T10:00:00.000Z' },
      pagePath: '/nightshift/neon-courier',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/games/neon-courier/landing/status', { credentials: 'include' });
    const frame = host.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.getAttribute('src')).toBe('/api/games/neon-courier/landing/preview?version=v9&lang=en');
    expect(host.textContent).toContain('Newest build with a landing: v9');

    const open = host.querySelector<HTMLAnchorElement>('a.studio-landing-open')!;
    expect(open.getAttribute('href')).toBe('/nightshift/neon-courier?landing=preview&version=v9');
    await act(async () => open.click());
    expect(onNavigate).toHaveBeenCalledWith('/nightshift/neon-courier?landing=preview&version=v9');
  });

  it('uses the owner address from the API, not the viewer handle', async () => {
    await show({
      allowed: true,
      published: true,
      latest: { version: 'v3', createdAt: '2026-12-19T10:00:00.000Z' },
      pagePath: '/owner-handle/neon-courier',
    });
    const open = host.querySelector<HTMLAnchorElement>('a.studio-landing-open')!;
    expect(open.getAttribute('href')).toBe('/owner-handle/neon-courier?landing=preview&version=v3');
  });

  it('lays the thumbnail out at 1280x800 and scales it down', async () => {
    await show({
      allowed: true,
      published: false,
      latest: { version: 'v9', createdAt: '2026-12-19T10:00:00.000Z' },
      pagePath: '/nightshift/neon-courier',
    });
    const frame = host.querySelector<HTMLIFrameElement>('iframe')!;
    expect(frame.getAttribute('width')).toBe('1280');
    expect(frame.getAttribute('height')).toBe('800');
    expect(frame.style.transform).toMatch(/^scale\(/);
    expect(frame.getAttribute('tabindex')).toBe('-1');
  });

  it('says a game off the list cannot deliver a landing', async () => {
    await show({ allowed: false, published: false, latest: null, pagePath: null }, false);
    expect(host.textContent).toContain('not on the landing list');
    expect(host.querySelector('iframe')).toBeNull();
    expect(host.querySelector('a.studio-landing-open')).toBeNull();
  });
});
