// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { retrySubmissionGate } from '../../retryGateApi.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';

vi.mock('../../retryGateApi.js', () => ({
  retrySubmissionGate: vi.fn(async () => ({ ok: true, version: 'v9', buildId: 'build-2' })),
}));

const hosts: Array<() => void> = [];

async function render(node: React.ReactElement, language = 'en') {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage(language);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
  hosts.push(() => {
    root.unmount();
    host.remove();
  });
  return host;
}

afterEach(() => {
  vi.clearAllMocks();
  while (hosts.length) hosts.pop()!();
});

describe('StudioBuildHistory retry gate button', () => {
  it('lets the creator re-run verification for a crashed latest build', async () => {
    const onRetried = vi.fn();
    const status = {
      status: 'needs_changes',
      phase: 'needs_changes',
      stall: 'gate_crashed',
      jobId: 7,
      slug: 'demo-game',
      recentBuilds: [
        {
          jobId: 7,
          version: 'v9',
          createdAt: '2026-12-06T11:07:30.000Z',
          mode: 'publish',
          verdict: 'red',
          status: 'crashed',
        },
      ],
    } as SubmissionStatus;

    const host = await render(<StudioBuildHistory status={status} token="tok-7" onRetried={onRetried} />);
    const summary = host.querySelector('.studio-build-history-summary') as HTMLElement;
    await act(async () => {
      summary.click();
    });

    const button = host.querySelector('[data-testid="retry-gate-btn"]') as HTMLButtonElement | null;
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain('Re-run verification');
    expect(host.textContent).toContain('Click "Re-run verification" below');

    await act(async () => {
      button?.click();
    });

    expect(retrySubmissionGate).toHaveBeenCalledWith('tok-7', 'v9');
    expect(onRetried).toHaveBeenCalledOnce();
  });

  it('does not show the retry button for ordinary red verification failures', async () => {
    const status = {
      status: 'needs_changes',
      phase: 'needs_changes',
      jobId: 7,
      slug: 'demo-game',
      recentBuilds: [
        {
          jobId: 7,
          version: 'v9',
          createdAt: '2026-12-06T11:07:30.000Z',
          mode: 'publish',
          verdict: 'red',
          failedStage: 'typecheck',
        },
      ],
    } as SubmissionStatus;

    const host = await render(<StudioBuildHistory status={status} token="tok-7" />);
    const summary = host.querySelector('.studio-build-history-summary') as HTMLElement;
    await act(async () => {
      summary.click();
    });

    expect(host.querySelector('[data-testid="retry-gate-btn"]')).toBeNull();
  });
});
