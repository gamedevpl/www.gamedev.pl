// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { notePendingReviews } from '../../pendingReviews.js';
import type { Proposal } from '../../proposalsApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioHome } from './StudioHome.js';
import { countPressingMatters, defaultStudioToken, studioMatters } from './studioHomeMatters.js';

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

describe('studio home matters', () => {
  it('orders groups by urgency and leaves old drafts last', () => {
    const groups = studioMatters(shelf, new Map([['live', 2]]));
    expect(groups.map((group) => [group.kind, group.games.map((one) => one.slug)])).toEqual([
      ['needs_fixes', ['broken']],
      ['proposals', ['live']],
      ['ready_to_submit', ['ready']],
      ['in_progress', ['moving']],
      ['idle', ['old-draft']],
    ]);
    expect(countPressingMatters(groups)).toBe(3);
  });

  it('offers recent games when nothing waits', () => {
    const calm = ['a', 'b', 'c'].map((slug, index) => game(slug, 'published', 3 - index));
    const groups = studioMatters(calm, new Map());
    expect(groups.map((group) => group.kind)).toEqual(['recent']);
    expect(groups[0]!.games.map((one) => one.slug)).toEqual(['c', 'b', 'a']);
    expect(countPressingMatters(groups)).toBe(0);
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
    onNavigate.mockClear();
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
      root.render(createElement(StudioHome, { games, hasMore: false, invites: null, hasInvites: false, onNavigate })),
    );
  const row = (kind: string) => host.querySelector<HTMLButtonElement>(`[data-kind="${kind}"] .studio-home-row`);

  it('takes each matter to the place that settles it', async () => {
    notePendingReviews([{ id: 'p', targetSlug: 'live', state: 'in_review' } as Proposal]);
    await render(shelf);
    expect(host.textContent).toContain('3 things to do across all your games.');
    act(() => row('needs_fixes')!.click());
    act(() => row('proposals')!.click());
    act(() => host.querySelector<HTMLButtonElement>('[data-testid="studio-home-resume"]')!.click());
    expect(onNavigate.mock.calls).toEqual([
      ['/studio/broken/thread'],
      ['/studio/live/details'],
      ['/studio/moving/thread'],
    ]);
  });

  it('folds long groups', async () => {
    await render(Array.from({ length: 6 }, (_, index) => game(`draft-${index}`, 'building', 5 + index)));
    const rows = () => host.querySelectorAll('.studio-home-row').length;
    expect(rows()).toBe(4);
    act(() => host.querySelector<HTMLButtonElement>('.studio-home-more')!.click());
    expect(rows()).toBe(6);
  });
});
