// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { getChannelPlayable, getSubmissionPreview, getSubmissionStatus } from '../../submissionApi.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { SubmissionStatusView } from './SubmissionStatusView.js';

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    getSubmissionStatus: vi.fn(),
    getSubmissionPreview: vi.fn(),
    getChannelPlayable: vi.fn(),
  };
});

const status = vi.mocked(getSubmissionStatus);
let stopReply: { status: number; body: unknown };
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  if (String(url).endsWith('/stop')) {
    return { ok: stopReply.status < 400, status: stopReply.status, json: async () => stopReply.body };
  }
  return { ok: true, status: 200, json: async () => ({}) };
});
let container: HTMLElement;
let root: ReturnType<typeof createRoot>;

async function flush() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

async function show(snapshot: SubmissionStatus, token = 'stop-round-token') {
  status.mockResolvedValue(snapshot);
  await act(async () => {
    root.render(createElement(SubmissionStatusView, { token, embedded: true }));
    await flush();
  });
}

async function click(selector: string) {
  await act(async () => {
    container.querySelector<HTMLButtonElement>(selector)?.click();
    await flush();
  });
}

const stopCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/stop'));

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
  vi.mocked(getSubmissionPreview).mockRejectedValue(new Error('no preview'));
  vi.mocked(getChannelPlayable).mockRejectedValue(new Error('no build'));
  vi.stubGlobal('fetch', fetchMock);
  stopReply = { status: 200, body: {} };
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it.each([
  ['a self round', { status: 'building', builder: 'self', events: [] }],
  ['a stopped round', { status: 'needs_changes', builder: 'platform', events: [] }],
  ['a round in review', { status: 'in_review', builder: 'platform', events: [] }],
  ['a handoff', { status: 'building', builder: 'platform', builderHandoff: { target: 'self' }, events: [] }],
] as const)('offers no stop for %s', async (_label, snapshot) => {
  await show(snapshot as unknown as SubmissionStatus);
  expect(container.querySelector('.status-round-stop-arm')).toBeNull();
});

it('offers stop while the AI repairs a red gate in the same round', async () => {
  await show({
    status: 'needs_changes',
    builder: 'platform',
    failure: { reason: 'gate_red' },
    events: [],
  } as unknown as SubmissionStatus);
  expect(container.querySelector('.status-round-stop-arm')).not.toBeNull();
});

it('stops a running platform round only after the confirm', async () => {
  await show({ status: 'building', phase: 'building', builder: 'platform', events: [] });
  const arm = container.querySelector<HTMLButtonElement>('.status-round-stop-arm');
  expect(arm?.textContent).toBe('Stop');

  await click('.status-round-stop-arm');
  expect(stopCalls()).toHaveLength(0);
  expect(container.textContent).toContain('Stop the AI?');
  expect(container.textContent).toContain("counts against today's limit");

  await click('.status-round-stop-no');
  expect(container.querySelector('.status-round-stop-confirm')).toBeNull();
  expect(stopCalls()).toHaveLength(0);

  stopReply = {
    status: 200,
    body: { ok: true, stopped: true, state: 'needs_changes', builder: 'platform', roundBudget: 'used' },
  };
  status.mockResolvedValue({
    status: 'needs_changes',
    builder: 'platform',
    failure: { reason: 'creator_stopped' },
    events: [],
  } as unknown as SubmissionStatus);
  const pollsBefore = status.mock.calls.length;
  await click('.status-round-stop-arm');
  await click('.status-round-stop-yes');

  expect(stopCalls()).toHaveLength(1);
  const [url, init] = stopCalls()[0]!;
  expect(url).toContain('/api/submissions/stop-round-token/stop');
  expect(init).toMatchObject({ method: 'POST', credentials: 'include' });
  expect(init?.body).toBeUndefined();
  expect(status.mock.calls.length).toBeGreaterThan(pollsBefore);
  expect(container.textContent).toContain('Stopped. The work so far stays in the game.');
  expect(container.querySelector('.status-round-stop-arm')).toBeNull();
  // The next round can still go to the creator's own agent.
  expect(container.querySelector('button.builder-mode-selector[aria-haspopup="dialog"]')).not.toBeNull();
});

it('keeps one stop control: the switch icon hides while Stop shows', async () => {
  await show({ status: 'building', phase: 'building', builder: 'platform', events: [] });
  expect(container.querySelector('.status-round-stop-arm')).not.toBeNull();
  expect(container.querySelector('.status-composer-stop')).toBeNull();
  expect(container.querySelector('[data-testid="active-switch-builder-self"]')?.textContent).toContain(
    'Switch to your agent',
  );
});

it('asks to try again when the round is still starting', async () => {
  await show({ status: 'building', phase: 'dispatched', builder: 'platform', events: [] });
  stopReply = { status: 409, body: { error: 'round_starting', state: 'dispatched' } };

  await click('.status-round-stop-arm');
  await click('.status-round-stop-yes');

  expect(stopCalls()).toHaveLength(1);
  expect(container.textContent).toContain('Try again in a moment');
  expect(container.querySelector('.status-round-stop-arm')).not.toBeNull();
});
