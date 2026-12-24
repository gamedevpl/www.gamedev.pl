// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { getSubmissionStatus, type SubmissionStatus } from '../../submissionApi.js';
import { StudioRail } from './StudioRail.js';
import { StudioShellPublish } from './StudioShellPublish.js';
import { SubmissionStatusView } from './SubmissionStatusView.js';
import { deriveStudioNextStep } from './studioNextStep.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import { changeHeadline } from './studioVersions.js';

vi.mock('../../submissionApi.js', async (original) => ({
  ...(await original<typeof import('../../submissionApi.js')>()),
  getSubmissionStatus: vi.fn(),
}));

const game: StudioShelfGame = {
  token: 'tok-kickoff',
  slug: 'kickoff',
  title: 'Kickoff',
  createdAt: '2026-12-20T00:00:00Z',
  lastKnownStatus: 'building',
};
// The agent delivered and left; our check has not reported yet.
const delivered: SubmissionStatus = {
  status: 'building',
  phase: 'building',
  stall: 'ended',
  agentEndedAt: '2026-12-24T22:58:30Z',
  events: [],
  recentBuilds: [
    { version: 'v7', createdAt: new Date().toISOString(), mode: 'preview', verdict: 'pending', summary: 'New kits.' },
    {
      version: 'v6',
      createdAt: '2026-12-24T08:00:00Z',
      mode: 'preview',
      verdict: 'green',
      summary: 'Sound. Not heard.',
    },
  ],
};

let host: HTMLDivElement;
let root: Root;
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

it('shows work on the game list instead of asking the creator to act', async () => {
  await act(async () =>
    root.render(
      createElement(StudioRail, {
        games: [{ ...game, working: true, createdAt: '2020-01-01T00:00:00Z' }],
        activeToken: game.token,
        place: 'game',
        coverOf: () => undefined,
        onSelectGame: vi.fn(),
        onNavigate: vi.fn(),
      }),
    ),
  );
  const row = host.querySelector('[data-testid="studio-rail-game"]')!;
  expect(row.getAttribute('aria-label')).toBe('Kickoff, work in progress');
  expect(row.querySelector('.studio-rail-dot.is-working')).not.toBeNull();
});

it('keeps the chat moving between the end of a round and its check', async () => {
  vi.mocked(getSubmissionStatus).mockResolvedValue(delivered);
  await act(async () => root.render(createElement(SubmissionStatusView, { token: game.token, embedded: true })));
  expect(host.textContent).toContain(i18n.t('studioPanel.buildBar.starting'));
  expect(host.textContent).not.toContain(i18n.t('statusView.stall.ended'));
});

async function publish(over: Partial<StudioShelfGame>) {
  const row = { ...game, ...over };
  const snapshot = deriveStudioPublishSnapshot({ game: row, status: delivered, userHandle: null, mode: 'build' });
  await act(async () =>
    root.render(
      createElement(StudioShellPublish, {
        game: row,
        status: delivered,
        snapshot: { ...snapshot, needsHandle: true },
        nextStep: deriveStudioNextStep(snapshot, delivered, true),
        mediaToken: row.token,
        editorMode: false,
        editorBlocker: null,
        played: true,
        submitEnabled: false,
        submit: {
          submitConfirm: { target: 'preview', changes: [] },
          closeSubmitConfirm: vi.fn(),
          confirmSubmit: vi.fn(),
        } as unknown as Parameters<typeof StudioShellPublish>[0]['submit'],
        onStatusAction: vi.fn(),
        onPlay: vi.fn(),
        onEditPage: vi.fn(),
      }),
    ),
  );
  return (id: string) => document.body.querySelector(`[data-testid="${id}"]`);
}

it('names every reason a first version cannot go, without agent notes', async () => {
  const find = await publish({});
  expect(find('studio-submit-changes')).toBeNull();
  const missing = find('studio-publish-missing')!.textContent;
  expect(missing).toContain(i18n.t('studioUi.publish.needsHandle'));
  expect(missing).toContain(i18n.t('studioShell.nextStep.text.preview_gate'));
});

it('lists short headlines for a game players already know', async () => {
  const find = await publish({ publishedVersion: 'v5', publishedAt: '2026-12-21T00:00:00Z' });
  const items = [...find('studio-submit-changes')!.querySelectorAll('li')].map((item) => item.textContent);
  expect(items).toEqual(['New kits.', 'Sound.']);
  expect(changeHeadline('One line without a stop')).toBe('One line without a stop');
});
