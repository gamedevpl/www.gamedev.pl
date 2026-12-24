// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameLandingStatus } from '@gamedevpl/contract';
import i18n from '../../i18n/index.js';

import { StudioLandingPanel } from './StudioLandingPanel.js';

vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({ user: { uid: 'g:1', name: 'Maker', email: 'maker@example.com' } }),
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await i18n.changeLanguage('en');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function show(status: GameLandingStatus, live = true) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(status), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const onNavigate = vi.fn();
  await act(async () => {
    root.render(createElement(StudioLandingPanel, { slug: 'neon-courier', title: 'Neon Courier', live, onNavigate }));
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
    const [steam, epic] = host.querySelectorAll('details.studio-store');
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
  it('loads analytics on demand, calculates rates and shows the right campaign', async () => {
    const { fetchMock } = await show({ allowed: true, published: true, latest: null, pagePath: '/games/neon-courier' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const report = {
      totals: {
        views: 8,
        visits: 6,
        plays: 3,
        notify: 1,
        stores: 5,
        scroll25: 6,
        scroll50: 5,
        scroll75: 2,
        scroll90: 1,
        scroll100: 0,
      },
      daily: [
        { day: '2026-02-28', views: 0, visits: 0 },
        { day: '2026-03-01', views: 8, visits: 6 },
      ],
      campaigns: [
        { utmSource: 'x', utmMedium: 'post', utmCampaign: 'launch', views: 8, visits: 6, plays: 3, stores: 2 },
      ],
    };
    fetchMock.mockResolvedValueOnce(Response.json(report));
    const details = host.querySelector<HTMLDetailsElement>('.landing-stats')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/games/neon-courier/landing/stats?days=7',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(details.textContent).toContain('x / post / launch');
    expect(details.querySelector('.ls-campaign-row')!.textContent).toMatch(/2$/);
    expect(details.textContent).toContain('Store clicks from before the campaign split: 3');
    await act(async () => details.querySelectorAll<HTMLButtonElement>('.ls-chart button')[1]!.click());
    expect(details.querySelector('.ls-dates')!.textContent).toContain('Views 8');
    expect(details.querySelector('.ls-row')!.textContent).toContain('38%');
    fetchMock.mockResolvedValueOnce(Response.json({ ...report, totals: { views: 0 } }));
    await act(async () => details.querySelectorAll<HTMLButtonElement>('.ls-period button')[2]!.click());
    expect(fetchMock).toHaveBeenLastCalledWith('/api/games/neon-courier/landing/stats?days=30', expect.anything());
    expect(details.textContent).toContain('No views');
    expect(details.textContent).not.toContain('x / post / launch');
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
    const details = host.querySelector<HTMLDetailsElement>('.studio-landing-meta')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toContain('Not published');
    expect(details.querySelector('code')?.textContent).toBe('v9');
    expect(host.querySelector('time')?.dateTime).toBe('2026-12-19T10:00:00.000Z');

    const open = host.querySelector<HTMLAnchorElement>('a.studio-landing-open')!;
    expect(open.textContent?.trim()).toBe('Preview');
    expect(open.closest('.studio-landing-preview')?.querySelector('iframe')).toBe(frame);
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

  it('shows setup instructions immediately when a first landing is needed', async () => {
    await show({ allowed: true, published: false, latest: null, pagePath: null }, false);
    const details = host.querySelector<HTMLDetailsElement>('.studio-landing-meta')!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('LANDING.html');
    expect(details.querySelector('code')).toBeNull();
    expect(host.querySelector('.studio-landing-preview')).toBeNull();
  });

  it('keeps the thumbnail without a preview link before the game goes live', async () => {
    await show(
      {
        allowed: true,
        published: false,
        latest: { version: 'v1', createdAt: '2026-12-19T10:00:00.000Z' },
        pagePath: '/nightshift/neon-courier',
      },
      false,
    );
    expect(host.querySelector('.studio-landing-preview iframe')).not.toBeNull();
    expect(host.querySelector('.studio-landing-open')).toBeNull();
  });

  const off = { allowed: false, published: false, latest: null, pagePath: '/nightshift/neon-courier' } as const;

  it('asks for a custom page in one click, naming the game, and remembers it', async () => {
    const { fetchMock, onNavigate } = await show(off);
    const request = host.querySelector('[data-testid="studio-landing-request"]')!;
    expect(request.textContent).toContain('maker@example.com');
    expect(request.querySelector('input')).toBeNull();
    fetchMock.mockResolvedValueOnce(Response.json({ status: 'ok' }, { status: 202 }));
    await act(async () => request.querySelector<HTMLButtonElement>('button')!.click());
    const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(url).toBe('/api/contact');
    expect(JSON.parse(init.body as string)).toMatchObject({
      name: 'Maker',
      email: 'maker@example.com',
      message: expect.stringContaining('neon-courier'),
    });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(host.querySelector('[role=status]')?.textContent).toContain('Request sent');
    expect(host.querySelector('button')).toBeNull();

    act(() => root.unmount());
    root = createRoot(host);
    await show(off);
    expect(host.querySelector('[role=status]')?.textContent).toContain('Request sent');
  });

  it('keeps the button when the request fails', async () => {
    const { fetchMock } = await show(off);
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'failed' }, { status: 502 }));
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click());
    expect(host.querySelector('[role=alert]')?.textContent).toContain('did not go through');
    expect(host.querySelector('button')?.disabled).toBe(false);
  });

  it('offers no custom page to a draft, which has no public page yet', async () => {
    await show({ ...off, pagePath: null }, false);
    expect(host.querySelector('[data-testid="studio-landing-later"]')?.textContent).toContain(
      'Once the game is published',
    );
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('iframe')).toBeNull();
  });
});
