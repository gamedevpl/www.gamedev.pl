// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioGame, StudioGamesResponse } from '../../studioApi.js';

const fetchStudioGames = vi.hoisted(() => vi.fn<() => Promise<StudioGamesResponse>>());

const USER = { uid: 'g:solo', name: 'Marek', handle: 'marek_dev' };
const LOGOUT = vi.fn();

vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({ user: USER, logout: LOGOUT }),
}));

vi.mock('../../studioApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return {
    ...actual,
    fetchStudioGames,
    fetchStudioHealth: vi.fn(async () => ({ days: [], truncated: false, games: [] })),
    fetchStudioScorecards: vi.fn(async () => []),
    fetchStudioSuggestions: vi.fn(async () => []),
  };
});

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    getSubmissionStatus: vi.fn(async () => ({ status: 'published', slug: 'solo-game', media: [] })),
    getSubmissionPreview: vi.fn(async () => {
      throw Object.assign(new Error('no preview'), { status: 409 });
    }),
    getChannelPlayable: vi.fn(async () => {
      throw Object.assign(new Error('no channel'), { status: 409 });
    }),
  };
});

const { CreatorStudioView } = await import('./CreatorStudioView.js');

const ONE_GAME: StudioGame = {
  token: 'tok-solo',
  title: 'Solo Game',
  slug: 'solo-game',
  createdAt: '2026-12-20T00:00:00Z',
  lastKnownStatus: 'published',
  publishedAt: '2026-12-20T01:00:00Z',
};

async function flushTicks() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe('Studio 1-game desktop inbox mount stability', () => {
  let host: HTMLDivElement;
  let root: Root;
  const origWidth = window.innerWidth;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    fetchStudioGames.mockReset().mockResolvedValue({ games: [ONE_GAME], truncated: false, totalGames: 1 });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('shows a pending editor invite with 1 game on desktop without refetch looping', async () => {
    let inviteCalls = 0;
    let transferCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/me/editor-invites/incoming')) {
          inviteCalls += 1;
          return {
            ok: true,
            json: async () => ({
              invites: [
                {
                  inviteId: 'inv-1',
                  slug: 'shared-racer',
                  status: 'pending',
                  counterparty: { profileName: 'Ada', handle: 'ada' },
                  createdAt: '2026-12-20T00:00:00Z',
                  expiresAt: '2026-12-27T00:00:00Z',
                },
              ],
            }),
          };
        }
        if (url.includes('/api/me/transfers')) {
          transferCalls += 1;
          return { ok: true, json: async () => ({ transfers: [] }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    await act(async () => {
      root.render(
        createElement(CreatorStudioView, { selectedGame: 'solo-game', onNavigate: vi.fn(), onPlay: vi.fn() }),
      );
      await flushTicks();
    });
    await act(flushTicks);

    const pinned = host.querySelector<HTMLElement>('[data-testid="studio-pinned-inboxes"]');
    expect(pinned).not.toBeNull();
    expect(pinned?.hidden).toBe(false);
    expect(pinned?.querySelector('[data-testid="studio-share-inbox"]')).not.toBeNull();
    expect(pinned?.textContent).toContain('shared-racer');
    expect(inviteCalls).toBe(1);
    expect(transferCalls).toBe(1);
  });

  it('shows a pending transfer offer with 1 game on desktop without refetch looping', async () => {
    let inviteCalls = 0;
    let transferCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/me/editor-invites/incoming')) {
          inviteCalls += 1;
          return { ok: true, json: async () => ({ invites: [] }) };
        }
        if (url.includes('/api/me/transfers')) {
          transferCalls += 1;
          return {
            ok: true,
            json: async () => ({
              transfers: [
                {
                  slug: 'comet-courier',
                  status: 'pending',
                  you: 'recipient',
                  counterparty: { profileName: 'Ada', handle: 'ada' },
                  createdAt: '2026-12-20T00:00:00Z',
                  expiresAt: '2026-12-27T00:00:00Z',
                },
              ],
            }),
          };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );

    await act(async () => {
      root.render(
        createElement(CreatorStudioView, { selectedGame: 'solo-game', onNavigate: vi.fn(), onPlay: vi.fn() }),
      );
      await flushTicks();
    });
    await act(flushTicks);

    const pinned = host.querySelector<HTMLElement>('[data-testid="studio-pinned-inboxes"]');
    expect(pinned).not.toBeNull();
    expect(pinned?.hidden).toBe(false);
    expect(pinned?.querySelector('[data-testid="studio-transfer-inbox"]')).not.toBeNull();
    expect(pinned?.textContent).toContain('comet-courier');
    expect(inviteCalls).toBe(1);
    expect(transferCalls).toBe(1);
  });
});
