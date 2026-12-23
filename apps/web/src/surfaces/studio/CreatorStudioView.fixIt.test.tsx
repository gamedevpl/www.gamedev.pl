// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatorStudioView } from './CreatorStudioView.js';
import i18n from '../../i18n/index.js';
import type { StudioGame, StudioGamesResponse } from '../../studioApi.js';

// A crash prompt goes to the chat, so the chat must be visible.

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

vi.mock('./StudioStage.js', () => ({
  StudioStage: (props: { onFixIt: (message: string) => void }) =>
    createElement('button', { 'data-testid': 'crash-fix-it', onClick: () => props.onFixIt('boom') }),
}));

function studioShelf(games: StudioGame[]): StudioGamesResponse {
  return { games, truncated: false, totalGames: games.length };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('CreatorStudioView crash fix', () => {
  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    authUser = { uid: 'g:studio-demo', name: 'Studio Demo' };
    fetchStudioHealth.mockReset().mockResolvedValue({ days: [], truncated: false, games: [] });
    fetchStudioScorecards.mockReset().mockResolvedValue([]);
    fetchStudioSuggestions.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('brings the chat back when Fix it is pressed with the agent panel open', async () => {
    await i18n.changeLanguage('en');
    fetchStudioGames.mockReset().mockResolvedValue(
      studioShelf([
        {
          token: 'token-coded',
          title: 'Sky Dodge',
          createdAt: '2026-07-30T09:00:00.000Z',
          lastKnownStatus: 'building',
          slug: 'sky-dodge',
          editable: true,
        },
      ]),
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onNavigate = vi.fn();
    const click = async (id: string) =>
      act(async () => {
        container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
        await flush();
      });
    await act(async () => {
      root.render(createElement(CreatorStudioView, { selectedGame: 'token-coded', onNavigate, onPlay: vi.fn() }));
      await flush();
    });
    await act(flush);
    await click('studio-agent-toggle');
    expect(container.querySelector('[data-testid="studio-agent-panel"]')).not.toBeNull();

    await click('crash-fix-it');
    expect(container.querySelector('[data-testid="studio-agent-panel"]')).toBeNull();
    expect(onNavigate).toHaveBeenLastCalledWith('/studio/sky-dodge/thread');
    root.unmount();
  });
});
