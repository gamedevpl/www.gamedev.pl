// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n/index.js';
import type { GameHealth } from '../../healthApi.js';
import { notePendingReviews } from '../../pendingReviews.js';
import type { Proposal } from '../../proposalsApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioMenuBadge } from './StudioMenuBadge.js';
import { playersHitErrors, useStudioMenuSignals, type StudioMenuSignals } from './studioMenuSignals.js';
import type { StudioNextStep } from './studioNextStep.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const live = {
  token: 't',
  title: 'Sky',
  slug: 'sky',
  lastKnownStatus: 'published',
  publishedAt: '2026-12-20T00:00:00Z',
} as StudioShelfGame;
const proposal = (id: string) => ({ id, state: 'in_review', targetSlug: 'sky' }) as Proposal;
const step = (id: StudioNextStep['id'], waitingOn: StudioNextStep['waitingOn']): StudioNextStep => ({
  id,
  waitingOn,
  action: null,
});
const quiet = step('published', 'nobody');

function read(over: Partial<Parameters<typeof useStudioMenuSignals>[0]> = {}): StudioMenuSignals {
  let result: StudioMenuSignals | undefined;
  const Probe = () => {
    result = useStudioMenuSignals({ game: live, nextStep: quiet, accepted: false, health: null, ...over });
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return result!;
}

describe('studio menu signals', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  afterEach(() => notePendingReviews([]));

  it('stays silent when nothing waits for the creator', () => {
    expect(read()).toEqual({ modes: {}, manage: {} });
    expect(read({ nextStep: step('building', 'agent') }).modes).toEqual({});
    expect(read({ nextStep: step('empty', 'you') }).modes).toEqual({});
  });

  it('marks Build on the creator’s move, until the version is kept', () => {
    expect(read({ nextStep: step('agent_asks', 'you') }).modes.build?.text).toContain('asked a question');
    expect(read({ nextStep: step('submit', 'you') }).modes.build).toBeDefined();
    expect(read({ nextStep: step('submit', 'you'), accepted: true }).modes.build).toBeUndefined();
  });

  it('counts player proposals in Overview and on Manage, for the owner only', () => {
    notePendingReviews([proposal('a'), proposal('b')]);
    const signals = read();
    expect(signals.manage.overview?.count).toBe(2);
    expect(signals.modes.manage?.count).toBe(2);
    expect(read({ game: { ...live, viewerRole: 'editor' } })).toEqual({ modes: {}, manage: {} });
  });

  it('marks Players only when errors are common', () => {
    expect(playersHitErrors({ errors: 4, sessions: 4 })).toBe(false);
    expect(playersHitErrors({ errors: 9, sessions: 100 })).toBe(false);
    const signals = read({ health: { errors: 10, sessions: 100 } as GameHealth });
    expect(signals.manage.stats).toBeDefined();
    expect(signals.modes.manage?.count).toBeUndefined();
  });

  it('shows a dot or a short count, and says why to screen readers', () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(createElement(StudioMenuBadge, { signal: { text: 'Why', count: 12 } })));
    expect(host.querySelector('.studio-menu-badge')?.textContent).toBe('9+');
    expect(host.querySelector('.studio-sr-only')?.textContent).toContain('Why');
    act(() => root.render(createElement(StudioMenuBadge, { signal: { text: 'Why' } })));
    expect(host.querySelector('.studio-menu-badge')?.textContent).toBe('');
    act(() => root.unmount());
  });
});
