// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatorStudioView } from './CreatorStudioView.js';
import i18n from '../../i18n/index.js';
import type { StudioGame, StudioGamesResponse } from '../../studioApi.js';

// The Start entry must work from a dead link too.

const fetchStudioGames = vi.fn();
const fetchStudioHealth = vi.fn();
const fetchStudioScorecards = vi.fn();
const fetchStudioSuggestions = vi.fn();
let authUser: { uid: string; name: string } | null = null;

vi.mock('../../AuthContext', () => ({
  useAuth: () => ({ user: authUser, logout: vi.fn() }),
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
    getSubmissionStatus: vi.fn(async () => ({ media: [] })),
  };
});

function studioShelf(games: StudioGame[]): StudioGamesResponse {
  return { games, truncated: false, totalGames: games.length };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('CreatorStudioView home', () => {
  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioHealth.mockReset().mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset().mockResolvedValue([]);
    fetchStudioSuggestions.mockReset().mockResolvedValue([]);
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('leads home from a link to a game that is not there', async () => {
    fetchStudioGames.mockReset().mockResolvedValue(
      studioShelf(
        ['one', 'two', 'three'].map((slug) => ({
          token: `token-${slug}`,
          title: slug,
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug,
          editable: true,
        })),
      ),
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onNavigate = vi.fn();
    const render = (selectedGame?: string) =>
      act(async () => {
        root.render(createElement(CreatorStudioView, { selectedGame, onNavigate, onPlay: vi.fn() }));
        await flush();
      });
    await render('gone');
    await act(flush);
    expect(container.querySelector('[data-testid="studio-home"]')).toBeNull();

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="studio-shelf-home"]')!.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/studio');
    await render();
    expect(container.querySelector('[data-testid="studio-home"]')).not.toBeNull();
    root.unmount();
  });
});
