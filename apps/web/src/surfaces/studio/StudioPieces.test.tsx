// @vitest-environment jsdom

import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import type { ActivityEntry } from './buildActivityFeed.js';
import { StudioPublishView } from './StudioPublishView.js';
import { StudioVersionTools } from './StudioVersionStrip.js';
import { resolveTab, tabAvailable } from './studioTabs.js';
import { studioVersions, versionNumber } from './studioVersions.js';
import { foldThread } from './threadFold.js';

const build = (version: string, createdAt: string) => ({
  version,
  createdAt,
  mode: 'preview' as const,
  verdict: 'green' as const,
});
const STATUS: SubmissionStatus = {
  status: 'in_review',
  slug: 'sky',
  totalBuildsCount: 14,
  recentBuilds: [build('v-c', '2026-12-03T00:00:00Z'), build('v-b', '2026-12-02T00:00:00Z')],
  media: [
    { source: 'channel', ref: 'late', createdAt: '2026-12-03T00:05:00Z' },
    { source: 'channel', ref: 'early', createdAt: '2026-12-02T00:05:00Z' },
    { source: 'channel', ref: 'mine', label: 'creator-reference', createdAt: '2026-12-02T00:01:00Z' },
  ],
};

const shelfGame = (over: Partial<StudioShelfGame>) =>
  ({ token: 'tok', title: 'Sky', slug: 'sky', editable: true, ...over }) as StudioShelfGame;

describe('studio tabs', () => {
  it('allows /edit on slugged non-editable games, never without slug', () => {
    const nonEditable = shelfGame({ editable: false });
    expect(tabAvailable(nonEditable, 'edit')).toBe(true);
    expect(resolveTab(nonEditable, 'edit')).toBe('edit');

    const unslugged = shelfGame({ slug: undefined, editable: false });
    expect(tabAvailable(unslugged, 'edit')).toBe(false);
    expect(resolveTab(unslugged, 'edit')).toBe('thread');
  });
});

describe('studio versions', () => {
  it('counts versions the way people do and pairs each with its own picture', () => {
    const versions = studioVersions('tok', STATUS);
    expect(versions.map((entry) => entry.number)).toEqual([14, 13]);
    expect(versions[0]!.frame).toContain('late');
    expect(versions[1]!.frame).toContain('early');
    expect(versionNumber(STATUS, 'gone')).toBeNull();
  });

  it('prefers the frame our check took of that very version', () => {
    const [head, older] = STATUS.recentBuilds!;
    const frame = { source: 'gate' as const, ref: 'v-b/goal.png' };
    const versions = studioVersions('tok', { ...STATUS, media: [], recentBuilds: [head!, { ...older!, frame }] });
    expect(versions[0]!.frame).toBeUndefined();
    expect(versions[1]!.frame).toMatch(/gate-frame\/v-b\/goal\.png$/);
  });
});

const entry = (id: string, kind: ActivityEntry['kind'], over: Partial<ActivityEntry> = {}) =>
  ({ id, kind, text: id, ...over }) as ActivityEntry;

describe('folding the conversation', () => {
  const thread = [
    entry('a', 'revision'),
    entry('b', 'event'),
    entry('c', 'event'),
    entry('d', 'revision'),
    entry('e', 'event'),
    entry('f', 'event'),
    entry('g', 'event'),
  ];
  const ids = (entries: ActivityEntry[]) => entries.map((one) => one.text).join('');

  it('keeps the last exchange open and folds the steps before the reply', () => {
    const { earlier, shown, steps } = foldThread(thread, false);
    expect([ids(earlier), ids(shown), ids(steps)]).toEqual(['abc', 'dg', 'ef']);
  });

  it('shows every step while the agent works', () => {
    expect(ids(foldThread(thread, true).shown)).toBe('defg');
  });

  it('never folds something that waits for the creator', () => {
    const open = [entry('p', 'event', { dreamsOffer: {} } as Partial<ActivityEntry>), ...thread];
    expect(ids(foldThread(open, false).earlier)).toBe('');
  });
});

describe('studio dialogs', () => {
  let host: HTMLDivElement;
  let root: Root;
  const find = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const publish = (over: Partial<ComponentProps<typeof StudioPublishView>> = {}) =>
    act(async () =>
      root.render(
        createElement(StudioPublishView, {
          isOpen: true,
          gameTitle: 'Sky',
          target: 'preview',
          changes: [],
          blocker: null,
          nextStep: { id: 'submit', waitingOn: 'you', action: 'submit' },
          played: true,
          busy: false,
          sent: false,
          onPlay: vi.fn(),
          onConfirm: vi.fn(),
          onClose: vi.fn(),
          ...over,
        }),
      ),
    );

  it('says what is missing and offers the one step that fixes it', async () => {
    const run = vi.fn();
    await publish({ blocker: 'No version yet.', fix: { label: 'Describe it', run } });
    expect(find('studio-submit-confirm')?.hasAttribute('disabled')).toBe(true);
    await act(async () => find('studio-publish-missing')!.querySelector('button')!.click());
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('nudges to play first without blocking', async () => {
    const onPlay = vi.fn();
    await publish({ played: false, onPlay });
    expect(find('studio-submit-confirm')?.hasAttribute('disabled')).toBe(false);
    await act(async () => document.body.querySelector<HTMLElement>('.studio-publish-missing button')!.click());
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('leaves the keyboard to account settings opened on top', async () => {
    const onClose = vi.fn();
    await publish({ onClose });
    const settings = document.createElement('div');
    settings.className = 'account-settings-modal-card';
    document.body.appendChild(settings);
    const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    escape();
    expect(onClose).not.toHaveBeenCalled();
    settings.remove();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows where a sent version is instead of a second send button', async () => {
    await publish({ nextStep: { id: 'final_check', waitingOn: 'platform', action: null } });
    expect(find('studio-submit-confirm')).toBeNull();
    expect(find('studio-publish-sent')!.querySelectorAll('.is-done')).toHaveLength(2);
  });

  it('compares two versions with one slider and closes on Escape', async () => {
    await act(async () =>
      root.render(
        createElement(StudioVersionTools, {
          slug: 'sky',
          versions: studioVersions('tok', STATUS),
          previewVersion: null,
          onSelect: vi.fn(),
          onOpenAll: vi.fn(),
          onReverted: vi.fn(),
          leaveEdit: (action: () => void) => action(),
          collapsed: false,
          expandLabel: '',
          onExpand: vi.fn(),
        }),
      ),
    );
    await act(async () => find('studio-version-compare-btn')!.click());
    expect(find('studio-compare')!.querySelectorAll('img')).toHaveLength(2);
    await act(async () => {
      find('studio-compare')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(find('studio-compare')).toBeNull();
  });
});
