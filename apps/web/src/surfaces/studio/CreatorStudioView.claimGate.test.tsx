// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatorStudioView } from './CreatorStudioView.js';
import { subscribeOpenAccountSettings } from '../../accountSettingsBus.js';
import i18n from '../../i18n/index.js';
import type { StudioGame, StudioGamesResponse } from '../../studioApi.js';

const fetchStudioGames = vi.fn();
const fetchStudioHealth = vi.fn();
const fetchStudioScorecards = vi.fn();
const fetchStudioSuggestions = vi.fn();
let authUser: { uid: string; name: string; handle?: string } | null = null;

vi.mock('../../AuthContext', () => ({
  useAuth: () => ({ user: authUser, logout: vi.fn(), refreshUser: vi.fn() }),
}));

vi.mock('../../studioApi', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return {
    ...actual,
    fetchStudioGames: (...args: unknown[]) => fetchStudioGames(...args),
    fetchStudioHealth: (...args: unknown[]) => fetchStudioHealth(...args),
    fetchStudioScorecards: (...args: unknown[]) => fetchStudioScorecards(...args),
    fetchStudioSuggestions: (...args: unknown[]) => fetchStudioSuggestions(...args),
    submitImprovement: vi.fn(),
  };
});

vi.mock('../../submissionApi', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    getSubmissionStatus: vi.fn(async () => ({ status: 'in_review', phase: 'ready_for_review', builder: 'self' })),
    getSubmissionPreview: vi.fn(async () => {
      throw Object.assign(new Error('no preview'), { status: 409 });
    }),
    getChannelPlayable: vi.fn(async () => {
      throw Object.assign(new Error('no channel'), { status: 409 });
    }),
    abandonSubmission: vi.fn(),
  };
});

function studioShelf(games: StudioGame[]): StudioGamesResponse {
  return { games, truncated: false, totalGames: games.length };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('CreatorStudioView claim-handle gate', () => {
  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    authUser = { uid: 'g:creator', name: 'Creator' };
    fetchStudioGames.mockReset();
    fetchStudioHealth.mockReset().mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset().mockResolvedValue([]);
    fetchStudioSuggestions.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    window.history.pushState(null, '', '/');
    vi.clearAllMocks();
  });

  async function renderInReview(handle?: string) {
    if (handle) authUser = { uid: 'g:creator', name: 'Creator', handle };
    fetchStudioGames.mockResolvedValue(
      studioShelf([
        {
          token: 'tok-review',
          title: 'Neon Drift',
          createdAt: '2026-08-01T00:00:00.000Z',
          lastKnownStatus: 'in_review',
          slug: 'neon-drift',
        },
      ]),
    );
    window.history.replaceState(null, '', '/studio/neon-drift');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(CreatorStudioView, { selectedGame: 'neon-drift', onNavigate: vi.fn(), onPlay: vi.fn() }),
      ),
    );
    await act(async () => {
      await fetchStudioGames.mock.results[0]?.value;
      await flush();
      await flush();
    });
    return { container, root };
  }

  const openPublish = (container: HTMLElement) =>
    act(async () => container.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')!.click());
  const missing = () => document.body.querySelector('[data-testid="studio-publish-missing"]');

  it('asks for a handle on the publish page and opens profile settings', async () => {
    const opened = vi.fn();
    const unsubscribe = subscribeOpenAccountSettings(opened);
    const { container, root } = await renderInReview();
    try {
      await openPublish(container);
      expect(missing()?.querySelector('button')?.textContent).toContain('Choose a creator name');
      expect(document.body.querySelector('[data-testid="studio-submit-confirm"]:not(:disabled)')).toBeNull();
      await act(async () => missing()!.querySelector('button')!.click());
      expect(opened).toHaveBeenCalledWith('profile');
    } finally {
      unsubscribe();
      await act(async () => root.unmount());
    }
  });

  it('does not ask for a handle once the creator has one', async () => {
    const { container, root } = await renderInReview('ada');
    await openPublish(container);
    expect(document.body.querySelector('[data-testid="studio-publish-view"]')?.textContent).not.toContain(
      'Choose a creator name',
    );
    await act(async () => root.unmount());
  });
});
