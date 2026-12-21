// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { GateHoldNotice } from './GateHoldNotice.js';
import { StudioStageCard } from './StudioStageCard.js';
import { deliverCodeSurface } from './codeSurfaceApi.js';

vi.mock('./codeSurfaceApi.js', () => ({ deliverCodeSurface: vi.fn() }));
const deliver = vi.mocked(deliverCodeSurface);
const onSettled = vi.fn();
const since = '2026-12-21T20:51:00.000Z';
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  vi.clearAllMocks();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = (hold: Parameters<typeof GateHoldNotice>[0]['hold'], slug: string | undefined = 'lemmings') =>
  act(async () => root.render(<GateHoldNotice hold={hold} slug={slug} onSettled={onSettled} />));
const click = () => act(async () => host.querySelector('button')!.click());

it('explains a pause and says when a retry is still held', async () => {
  deliver.mockResolvedValue({ accepted: false, rejected: 'gate_capacity' });
  await render({ state: 'paused', since, mode: 'publish' });
  expect(host.textContent).toContain('on hold on our side');
  expect(host.querySelector('button')?.textContent).toContain('Try again');
  await click();
  expect(deliver).toHaveBeenCalledWith('lemmings', 'publish');
  expect(host.textContent).toContain('still on hold');
  expect(onSettled).toHaveBeenCalledOnce();
});

it('sends the saved version once checks resume', async () => {
  deliver.mockResolvedValue({ accepted: true, slug: 'lemmings', version: 'v2', mode: 'preview', gateStarted: true });
  await render({ state: 'ready', since, mode: 'preview' });
  expect(host.querySelector('button')?.textContent).toContain('Send the saved version');
  await click();
  expect(host.textContent).toContain('Sent.');
  expect(host.querySelector('button')).toBeNull();
});

it('names the reset time and keeps the button after an error', async () => {
  deliver.mockRejectedValue(new Error('offline'));
  await render({ state: 'daily_cap', since, mode: 'preview', resetsAt: '2026-12-22T00:00:00.000Z' });
  expect(host.textContent).toMatch(/reset .*2026/);
  await click();
  expect(host.textContent).toContain('Could not send');
  expect(host.querySelector('button')?.disabled).toBe(false);
});

it('offers no button to a viewer who cannot deliver', async () => {
  const hold = { state: 'paused', since, mode: 'preview' } as const;
  await act(async () => root.render(<GateHoldNotice hold={hold} onSettled={onSettled} />));
  expect(host.querySelector('button')).toBeNull();
  await render({ state: 'paused', since });
  expect(host.querySelector('button')).toBeNull();
});

it('points the empty stage at the saved version', async () => {
  const status = {
    status: 'building',
    stall: 'ended',
    agentEndedAt: since,
    gateHold: { state: 'paused', since },
  } as const;
  await act(async () => root.render(<StudioStageCard status={status} />));
  expect(host.querySelector('.studio-stage-card-detail')?.textContent).toContain('saved and waiting');
});
