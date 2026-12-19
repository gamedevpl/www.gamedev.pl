// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameLandingStatus } from '@gamedevpl/contract';
import i18n from '../../i18n/index.js';

vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({ user: { uid: 'g:owner', handle: 'nightshift' } }),
}));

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
  it('previews the newest build landing and opens it at the game address', async () => {
    const { fetchMock, onNavigate } = await show({
      allowed: true,
      published: false,
      latest: { version: 'v9', createdAt: '2026-12-19T10:00:00.000Z' },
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

  it('says a game off the list cannot deliver a landing', async () => {
    await show({ allowed: false, published: false, latest: null }, false);
    expect(host.textContent).toContain('not on the landing list');
    expect(host.querySelector('iframe')).toBeNull();
    expect(host.querySelector('a.studio-landing-open')).toBeNull();
  });
});
