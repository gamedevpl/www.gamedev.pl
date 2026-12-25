// @vitest-environment jsdom
import { act, useState, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StudioGame } from '../../studioApi.js';
import { StatsSection, type StudioStatsView } from './StudioStatsSection.js';

const performance = vi.hoisted(() => vi.fn(() => null));
vi.mock('./StudioPerformance.js', () => ({ StudioPerformance: performance }));
const status = vi.hoisted(() => vi.fn());
vi.mock('../../landingMessage.js', () => ({ fetchLandingStatus: status }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));

beforeEach(() => status.mockReset().mockResolvedValue({ allowed: false }));
afterEach(() => vi.unstubAllGlobals());

function Stats(props: Omit<ComponentProps<typeof StatsSection>, 'view' | 'onViewChange'>) {
  const [view, setView] = useState<StudioStatsView>('traffic');
  return <StatsSection {...props} view={view} onViewChange={setView} />;
}

it.each([
  { live: false as const, viewerRole: 'owner' as const, mounted: false },
  { live: undefined, viewerRole: 'owner' as const, mounted: true },
  { live: undefined, viewerRole: 'editor' as const, mounted: false },
])('mounts performance only for a live owned game: %j', async ({ live, viewerRole, mounted }) => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  performance.mockClear();
  const container = document.createElement('div');
  const root = createRoot(container);
  const game = { slug: 'space-hop', publishedAt: '2026-10-04T00:00:00Z', live, viewerRole } as StudioGame;
  try {
    await act(async () =>
      root.render(
        <Stats
          game={game}
          health={null}
          days={7}
          healthDays={null}
          truncated={false}
          scorecard={null}
          onDaysChange={() => {}}
        />,
      ),
    );
    expect(performance.mock.calls.length > 0).toBe(mounted);
  } finally {
    await act(async () => root.unmount());
  }
});

it('keeps feedback one click away and separates its nightly window from traffic and settings', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <Stats
          game={{ slug: 'space-hop', publishedAt: '2026-10-04' } as StudioGame}
          health={null}
          days={7}
          healthDays={[]}
          truncated={false}
          scorecard={{
            slug: 'space-hop',
            windowDays: 28,
            computedAt: '2026-10-04T00:00:00Z',
            truncated: false,
            votes: { up: 2, down: 1 },
            feedbackCount: 4,
            untrustedThemes: [{ theme: '<script>bad</script>', count: 1 }],
          }}
          onDaysChange={() => {}}
        />,
      ),
    );
    const button = [...container.querySelectorAll('nav button')].find((item) =>
      item.textContent?.includes('view.feedback'),
    )! as HTMLButtonElement;
    expect(button.textContent).toContain('7');
    await act(async () => button.click());
    const feedback = container.querySelector('section[aria-label="studioPanel.stats.reactions"]')!;
    expect(feedback.hasAttribute('hidden')).toBe(false);
    expect(container.querySelector('.health-windows')?.hasAttribute('hidden')).toBe(true);
    expect(feedback.textContent).toContain('<script>bad</script>');
    expect(feedback.querySelector('script')).toBeNull();
    expect(feedback.querySelector('.studio-autonomy')).toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

it('shows the game page numbers for the shared window, and only with a published page', async () => {
  const report = {
    totals: { views: 8, visits: 6, plays: 3, notify: 1, stores: 5, scroll25: 6, scroll50: 5, scroll75: 2, scroll90: 1 },
    daily: [{ day: '2026-03-01', views: 8, visits: 6 }],
    campaigns: [{ utmSource: 'x', utmMedium: 'post', utmCampaign: 'launch', views: 8, visits: 6, plays: 3, stores: 2 }],
  };
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(report));
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = (slug: string, days: number) =>
    act(async () =>
      root.render(
        <Stats
          game={{ slug, publishedAt: '2026-10-04' } as StudioGame}
          health={null}
          days={days}
          healthDays={[]}
          truncated={false}
          scorecard={null}
          onDaysChange={() => {}}
        />,
      ),
    );
  const pageTab = () =>
    [...container.querySelectorAll<HTMLButtonElement>('nav button')].find((item) =>
      item.textContent?.includes('view.page'),
    );
  try {
    await render('no-page', 7);
    expect(pageTab()).toBeUndefined();

    status.mockResolvedValue({ allowed: true, published: true, pagePath: '/games/space-hop' });
    await render('space-hop', 7);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => pageTab()!.click());
    expect(fetchMock.mock.lastCall![0]).toBe('/api/games/space-hop/landing/stats?days=7');
    expect(container.textContent).toContain('x / post / launch');
    expect(container.querySelector('.ls-row')!.textContent).toContain('38%');

    await render('space-hop', 30);
    expect(fetchMock.mock.lastCall![0]).toBe('/api/games/space-hop/landing/stats?days=30');
    await act(async () => container.querySelector<HTMLButtonElement>('.studio-days-reload')!.click());
    expect(fetchMock).toHaveBeenCalledTimes(3);
  } finally {
    await act(async () => root.unmount());
  }
});
