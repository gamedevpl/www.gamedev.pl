// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { createStatusActionHandler, deriveStudioNextStep } from './studioNextStep.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';

const askOwnerToSubmit = vi.fn(async () => {});
vi.mock('../../editorInviteApi.js', () => ({ askOwnerToSubmit }));
const revertGameVersion = vi.fn(async () => ({ token: 'tok-new', roundOpened: 3 }));
vi.mock('../../submissionApi.js', async (original) => ({ ...(await original<object>()), revertGameVersion }));

const { StudioStatusPill } = await import('./StudioStatusPill.js');
const { StudioVersionStrip, StudioVersionTools } = await import('./StudioVersionStrip.js');
const { studioVersions } = await import('./studioVersions.js');
const { useAskOwnerToSubmit } = await import('./useAskOwnerToSubmit.js');

const GAME: StudioShelfGame = {
  token: 'tok-1',
  title: 'Biplane Skirmish',
  slug: 'biplane-skirmish',
  lastKnownStatus: 'building',
  createdAt: '2026-12-20T00:00:00Z',
};
const BUILDS: NonNullable<SubmissionStatus['recentBuilds']> = [
  { version: '20261222-cccccc', createdAt: '2026-12-22T00:00:00Z', mode: 'preview', verdict: 'green' },
  { version: '20261221-bbbbbb', createdAt: '2026-12-21T00:00:00Z', mode: 'preview', verdict: 'green' },
  { version: '20261220-aaaaaa', createdAt: '2026-12-20T00:00:00Z', mode: 'publish', verdict: 'red' },
];

function stepFor(
  status: SubmissionStatus | null,
  game: Partial<StudioShelfGame> = {},
  userHandle: string | null = 'm',
) {
  const full = { ...GAME, ...game };
  const snapshot = deriveStudioPublishSnapshot({ game: full, status, userHandle, mode: 'build' });
  const step = deriveStudioNextStep(snapshot, status, full.viewerRole !== 'editor');
  return [step.id, step.waitingOn, step.action];
}

describe('what happens next', () => {
  let host: HTMLDivElement;
  let root: Root;
  const find = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  const click = (element: Element | null | undefined) => act(async () => (element as HTMLElement).click());

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    vi.clearAllMocks();
    // jsdom has no dialog methods.
    HTMLDialogElement.prototype.close = vi.fn();
    HTMLDialogElement.prototype.showModal = vi.fn();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('names who moves next and one step for every state', () => {
    const live = { live: undefined, publishedAt: '2026-12-20T00:00:00Z', lastKnownStatus: 'published' as const };
    expect(stepFor({ status: 'in_review', canSeal: true })).toEqual(['submit', 'you', 'submit']);
    expect(stepFor({ status: 'in_review', canSeal: true }, { viewerRole: 'editor' })).toEqual([
      'owner_submits',
      'owner',
      'ask_owner',
    ]);
    expect(stepFor({ status: 'needs_changes' })).toEqual(['fix', 'you', 'fix']);
    expect(stepFor({ status: 'needs_changes' }, live)).toEqual(['fix', 'you', 'fix']);
    expect(stepFor({ status: 'building', stall: 'awaiting_input' })).toEqual(['agent_asks', 'you', 'reply']);
    expect(stepFor({ status: 'building', builder: 'self' })).toEqual(['connect_agent', 'you', 'connect_agent']);
    expect(stepFor({ status: 'building' })).toEqual(['building', 'agent', 'watch_build']);
    expect(stepFor({ status: 'publishing' })).toEqual(['publishing', 'platform', null]);
    expect(stepFor({ status: 'published', slug: 'biplane-skirmish' }, live)).toEqual([
      'published',
      'nobody',
      'open_players',
    ]);
    expect(stepFor(null, { lastKnownStatus: null })).toEqual(['empty', 'you', 'describe']);
  });

  it('waits for the preview check after the agent left', () => {
    const left = { status: 'building', builder: 'self', stall: 'ended' } as const;
    const checking = ['preview_gate', 'platform', 'watch_build'];
    const pending = [
      { version: 'v3', createdAt: '2026-12-22T00:00:00Z', mode: 'preview', verdict: 'pending' },
    ] as const;
    const gateProgress = { stage: 'build', index: 1, total: 4, lane: 'preview' } as unknown as NonNullable<
      SubmissionStatus['gateProgress']
    >;
    expect(stepFor({ ...left, recentBuilds: [...pending], gateProgress })).toEqual(checking);
    expect(stepFor({ ...left, recentBuilds: [...pending] })).toEqual(checking);
    expect(stepFor({ ...left, jobId: 8, recentBuilds: [{ ...pending[0], jobId: 7 }] })[0]).toBe('agent_quiet');
    expect(stepFor({ ...left, recentBuilds: BUILDS })).toEqual(['agent_quiet', 'you', 'watch_build']);
    expect(stepFor({ ...left, stall: 'gate_not_started', recentBuilds: [...pending], agentEndedAt: 'x' })[0]).toBe(
      'agent_quiet',
    );
  });

  it('has copy in both languages for every step', async () => {
    const ids = ['publishing', 'full_gate', 'final_check', 'agent_asks', 'connect_agent', 'agent_quiet'];
    ids.push('preview_gate', 'fix', 'submit', 'owner_submits', 'building', 'published', 'empty');
    for (const lng of ['en', 'pl']) {
      await i18n.changeLanguage(lng);
      for (const id of ids) expect(i18n.exists(`studioShell.nextStep.text.${id}`, { lng })).toBe(true);
    }
  });

  it('opens from the pill, runs the step and closes on Escape', async () => {
    const onAction = vi.fn();
    await act(async () =>
      root.render(
        createElement(StudioStatusPill, {
          tone: 'preview',
          label: 'Preview passed',
          step: { id: 'submit', waitingOn: 'you', action: 'submit' },
          onAction,
        }),
      ),
    );
    const pill = find('studio-status-pill')!;
    await click(pill);
    expect(find('studio-status-panel')?.textContent).toContain('Your move');
    await act(async () => {
      find('studio-status-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(find('studio-status-panel')).toBeNull();
    expect(document.activeElement).toBe(pill);

    await click(pill);
    await click(find('studio-status-action'));
    expect(onAction).toHaveBeenCalledWith('submit');
    expect(find('studio-status-panel')).toBeNull();
  });

  it('sends a submit that cannot run yet to Build, and players to their tab', () => {
    const openTab = vi.fn();
    const askForFix = vi.fn();
    const run = createStatusActionHandler({ submit: null, askForFix, openTab });
    run('submit');
    run('open_players');
    run('connect_agent');
    run('fix');
    expect(openTab.mock.calls).toEqual([['thread'], ['details', 'stats'], ['details', 'cli'], ['thread']]);
    expect(askForFix).toHaveBeenCalledTimes(1);
  });

  it('asks the owner once and lets a failed request be repeated', async () => {
    const Harness = () => {
      const { state, ask } = useAskOwnerToSubmit('biplane-skirmish');
      return createElement('button', { 'data-testid': 'ask', onClick: () => void ask() }, state);
    };
    askOwnerToSubmit.mockRejectedValueOnce(new Error('502'));
    await act(async () => root.render(createElement(Harness)));
    await click(find('ask'));
    expect(find('ask')?.textContent).toBe('failed');
    await click(find('ask'));
    await click(find('ask'));
    expect(find('ask')?.textContent).toBe('sent');
    expect(askOwnerToSubmit).toHaveBeenCalledTimes(2);
  });

  it('keeps a late answer on the game it was asked for', async () => {
    let answer = () => {};
    askOwnerToSubmit.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
    const Harness = ({ slug }: { slug: string }) => {
      const { state, ask } = useAskOwnerToSubmit(slug);
      return createElement('button', { 'data-testid': 'ask', onClick: () => void ask() }, state);
    };
    const show = (slug: string) => act(async () => root.render(createElement(Harness, { slug })));
    await show('game-a');
    await click(find('ask'));
    await show('game-b');
    await act(async () => answer());
    expect(find('ask')?.textContent).toBe('idle');
    await show('game-a');
    expect(find('ask')?.textContent).toBe('sent');
  });

  it('shows an older version without touching anything, and restores it on request', async () => {
    const onReverted = vi.fn();
    const onSelect = vi.fn();
    let preview: string | null = null;
    let release = () => {};
    const status: SubmissionStatus = {
      status: 'in_review',
      slug: 'biplane-skirmish',
      canSeal: true,
      totalBuildsCount: 9,
      recentBuilds: BUILDS,
    };
    const versions = studioVersions('tok-1', status);
    const select = (version: string | null) => {
      preview = version;
      onSelect(version);
    };
    const render = () =>
      act(async () =>
        root.render(
          createElement(
            'div',
            null,
            createElement(StudioVersionStrip, {
              title: 'Biplane',
              status,
              versions,
              previewVersion: preview,
              onSelect: select,
              onOpenAll: vi.fn(),
            }),
            createElement(StudioVersionTools, {
              slug: 'biplane-skirmish',
              versions,
              previewVersion: preview,
              onSelect: select,
              onOpenAll: vi.fn(),
              onReverted,
              leaveEdit: (action: () => void) => {
                release = action;
              },
              collapsed: false,
              expandLabel: '',
              onExpand: vi.fn(),
            }),
          ),
        ),
      );
    await render();
    const shots = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.studio-version'));
    expect(
      shots().map((shot) => [shot.querySelector('small')?.textContent?.split(' · ')[0], shot.ariaPressed]),
    ).toEqual([
      ['9', 'true'],
      ['8', 'false'],
      ['7', 'false'],
    ]);
    expect(find('studio-version-old')).toBeNull();

    await click(shots()[1]);
    await render();
    expect(onSelect).toHaveBeenLastCalledWith('20261221-bbbbbb');
    expect(find('studio-version-old')).not.toBeNull();
    expect(revertGameVersion).not.toHaveBeenCalled();

    // Restoring takes two clicks: ask, then confirm.
    await click(host.querySelector('.studio-build-action-btn.is-revert'));
    await click(host.querySelector('.qa-confirm-btn.primary-btn'));
    // Nothing is sent until the save guard lets go.
    expect(revertGameVersion).not.toHaveBeenCalled();
    await act(async () => release());
    expect(revertGameVersion).toHaveBeenCalledWith('biplane-skirmish', '20261221-bbbbbb');
    expect(onReverted).toHaveBeenCalledWith({ version: '20261221-bbbbbb', token: 'tok-new', roundOpened: 3 });

    await click(shots()[0]);
    await render();
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(find('studio-version-old')).toBeNull();
  });
});
