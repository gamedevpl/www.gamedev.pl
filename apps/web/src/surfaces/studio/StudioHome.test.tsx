// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { notePendingReviews } from '../../pendingReviews.js';
import type { Proposal } from '../../proposalsApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioHome } from './StudioHome.js';
import type { CatalogEntry } from '../../catalog.js';
import { releasesOf } from '../../releases.js';
import { StudioLibrary } from './StudioLibrary.js';
import { defaultStudioToken, planStudioHome } from './studioHomeMatters.js';
import { StudioToastHost } from './StudioToast.js';

const submitFeedback = vi.hoisted(() => vi.fn(async () => ({ roundStarted: false })));
vi.mock('../../submissionApi.js', async (original) => ({
  ...(await original<object>()),
  submitFeedback,
  getSubmissionStatus: vi.fn(async () => ({ status: 'building' })),
}));

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const game = (
  slug: string,
  lastKnownStatus: StudioShelfGame['lastKnownStatus'],
  days = 1,
  over: Partial<StudioShelfGame> = {},
): StudioShelfGame => ({
  token: `job-${slug}`,
  title: slug,
  slug,
  createdAt: ago(days + 30),
  lastActivityAt: ago(days),
  lastKnownStatus,
  ...(lastKnownStatus === 'published' ? { publishedAt: ago(2) } : {}),
  ...over,
});

const shelf = [
  game('old-draft', 'building', 9),
  game('moving', 'building', 0),
  game('ready', 'in_review'),
  game('broken', 'needs_changes', 5),
  game('live', 'published', 3),
];

describe('studio home plan', () => {
  it('splits games by who moves next, newest first', () => {
    const plan = planStudioHome(
      [...shelf, game('asking', 'building', 2, { awaitsReply: true })],
      new Map([['live', 2]]),
    );
    expect(plan.waiting.map(({ kind, game: one }) => [kind, one.slug])).toEqual([
      ['ready_to_submit', 'ready'],
      ['asks', 'asking'],
      ['proposals', 'live'],
      ['needs_fixes', 'broken'],
    ]);
    expect(plan.working.map((one) => one.slug)).toEqual(['moving']);
    expect(plan.drafts.map((one) => one.slug)).toEqual(['old-draft']);
  });

  it('leaves out what was set aside, but never what AI is doing', () => {
    const plan = planStudioHome(shelf, new Map([['live', 2]]), () => true);
    expect([plan.waiting.length, plan.drafts.length, plan.working.length]).toEqual([0, 0, 1]);
  });

  it('opens the only game directly below three games, and the home from three up', () => {
    expect(defaultStudioToken(shelf.slice(0, 2))).toBe('job-moving');
    expect(defaultStudioToken(shelf.slice(0, 2), 'job-old-draft')).toBe('job-old-draft');
    expect(defaultStudioToken(shelf, 'job-moving')).toBeNull();
    expect(defaultStudioToken([])).toBeNull();
  });
});

describe('StudioHome', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onNavigate = vi.fn();

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    localStorage.clear();
    vi.clearAllMocks();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
      notePendingReviews([]);
    });
    host.remove();
  });

  const render = (games: StudioShelfGame[]) =>
    act(async () =>
      root.render(
        createElement(
          'div',
          null,
          createElement(StudioHome, {
            games,
            totalGames: games.length,
            hasMore: false,
            coverOf: () => undefined,
            invites: null,
            hasInvites: false,
            onNavigate,
          }),
          createElement(StudioToastHost),
        ),
      ),
    );
  const find = (testId: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
  const click = (element: Element | null | undefined) => act(async () => (element as HTMLElement).click());
  const button = (text: string) =>
    Array.from(host.querySelectorAll('button')).find((one) => one.textContent?.trim() === text);

  it('takes each matter to the place that settles it', async () => {
    notePendingReviews([{ id: 'p', targetSlug: 'live', state: 'in_review' } as Proposal]);
    await render(shelf);
    expect(host.querySelector('h1')?.textContent).toBe('3 games are waiting for you');
    await click(find('studio-home-main'));
    await click(host.querySelector('.studio-home-card[data-kind="proposals"] button'));
    await click(host.querySelector('.studio-home-card[data-kind="needs_fixes"] button'));
    await click(host.querySelector('[data-testid="studio-home-working"] button'));
    expect(onNavigate.mock.calls).toEqual([
      ['/studio/ready/playtest'],
      ['/studio/live/details'],
      ['/studio/broken/thread'],
      ['/studio/moving/thread'],
    ]);
  });

  it('answers the agent without opening the game', async () => {
    await render([game('asking', 'building', 1, { awaitsReply: true }), ...shelf.slice(4), game('b', 'published', 9)]);
    const input = host.querySelector<HTMLInputElement>('[data-testid="studio-home-answer"] input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Red');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(host.querySelector('[data-testid="studio-home-answer"] button[type="submit"]'));
    expect(submitFeedback).toHaveBeenCalledWith('job-asking', expect.stringContaining('Red'));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(host.querySelector('.studio-home-answer-sent')).not.toBeNull();
  });

  it('turns a long list into one game at a time', async () => {
    await render(Array.from({ length: 10 }, (_, index) => game(`ready-${index}`, 'in_review', 1 + index)));
    const lead = () => host.querySelector('.studio-home-hero h2')?.textContent;
    expect(lead()).toBe('ready-0');
    expect(host.querySelector('.studio-home-side')).toBeNull();
    await click(button('Later'));
    expect(lead()).toBe('ready-1');
  });

  it('puts drafts aside and brings them back with one undo', async () => {
    await render(Array.from({ length: 3 }, (_, index) => game(`draft-${index}`, 'building', 5 + index)));
    const lead = () => host.querySelector('[data-testid="studio-home-draft"] h2')?.textContent;
    expect(lead()).toBe('draft-0');
    await click(button('Set aside'));
    expect(lead()).toBe('draft-1');
    await click(document.body.querySelector('.studio-toast button'));
    expect(lead()).toBe('draft-0');
  });

  it('pins a game in the library and finds it first', async () => {
    const games = [game('one', 'published', 1), game('two', 'published', 2), game('three', 'building', 0)];
    const show = () =>
      act(async () =>
        root.render(
          createElement(StudioLibrary, {
            games,
            totalGames: 3,
            pages: { hasMore: false, pending: false, failed: false, loadMore: vi.fn() },
            coverOf: () => undefined,
            query: '',
            onQueryChange: vi.fn(),
            onSelectGame: vi.fn(),
            onNewGame: vi.fn(),
          }),
        ),
      );
    await show();
    const titles = () => Array.from(host.querySelectorAll('.studio-tile strong')).map((title) => title.textContent);
    expect(titles()).toEqual(['three', 'one', 'two']);
    await click(host.querySelectorAll('.studio-library-menu > button')[2]);
    await click(button(i18n.t('studioUi.library.pin')));
    expect(titles()).toEqual(['two', 'three', 'one']);
  });

  it('lists a standalone release and opens it by slug', async () => {
    const onOpenRelease = vi.fn();
    const release = { slug: 'demo', title: 'Demo', creatorHandle: 'ada', standalone: true } as CatalogEntry;
    await act(async () =>
      root.render(
        createElement(StudioLibrary, {
          games: [game('one', 'published')],
          releases: [release],
          onOpenRelease,
          totalGames: 1,
          pages: { hasMore: false, pending: false, failed: false, loadMore: vi.fn() },
          coverOf: () => undefined,
          query: '',
          onQueryChange: vi.fn(),
          onSelectGame: vi.fn(),
          onNewGame: vi.fn(),
        }),
      ),
    );
    await click(find('studio-library-release'));
    expect(onOpenRelease).toHaveBeenCalledWith('demo');
    expect(host.querySelector('[data-filter="all"]')?.textContent).toContain('2');
    expect(releasesOf([release, { ...release, slug: 'built', standalone: undefined }], 'Ada')).toEqual([release]);
    expect(releasesOf([release], undefined)).toEqual([]);
  });
});
