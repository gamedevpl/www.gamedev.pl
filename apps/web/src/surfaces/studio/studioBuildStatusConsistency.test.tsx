// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBarModel } from '../../buildBarModel.js';
import i18n from '../../i18n/index.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';

const unmounts: Array<() => void> = [];
const version = 'v20261013T004711987Z-6c803e66a65b';
const t = (key: string) => i18n.t(key);

async function render(status: SubmissionStatus) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<StudioBuildHistory status={status} />);
  });
  unmounts.push(() => {
    root.unmount();
    host.remove();
  });
  return host;
}

afterEach(() => {
  while (unmounts.length) unmounts.pop()!();
});

describe('Studio status after a round without a new delivery', () => {
  it.each<Partial<SubmissionStatus>>([
    { status: 'in_review', phase: 'ready_for_review' },
    { status: 'published', phase: 'published' },
    { status: 'needs_changes', phase: 'failed' },
    { status: 'abandoned', phase: 'abandoned' },
    { status: 'building', stall: 'ended' },
    { status: 'building', stall: 'quiet' },
  ])('keeps the model and history idle for $status / $phase / $stall', async (round) => {
    const status: SubmissionStatus = {
      status: 'in_review',
      ...round,
      jobId: 42,
      recentBuilds: [
        {
          jobId: 41,
          version,
          createdAt: '2026-10-13T00:47:11.987Z',
          mode: 'publish',
          verdict: 'green',
          finishedInMs: 300_000,
        },
      ],
    };
    const host = await render(status);
    const bar = buildBarModel(status, t, { liveVersion: version });

    expect(host.querySelector('.studio-build-history-live')?.textContent).toBe('No build is running right now');
    expect(bar?.label).toBe('Checks passed');
    expect(bar?.state).toBe('green');
    expect(bar?.etaMinutes).toBeNull();
    expect(bar?.liveTag).toBe('#6c803e');
  });

  it.each(['preview', 'publish'] as const)(
    'keeps both model and history busy for a pending %s after agent end',
    async (mode) => {
      const status: SubmissionStatus = {
        status: 'building',
        phase: mode === 'preview' ? 'building' : 'submitted',
        stall: 'ended',
        jobId: 42,
        ...(mode === 'preview'
          ? { gateProgress: { lane: mode, stage: 'preparing', index: 0, total: 6, at: '2026-10-13T00:47:12.000Z' } }
          : {}),
        recentBuilds: [{ jobId: 42, version, createdAt: '2026-10-13T00:47:11.987Z', mode, verdict: 'pending' }],
      };
      const host = await render(status);
      const bar = buildBarModel(status, t, { liveVersion: version });

      expect(host.querySelector('.studio-build-history-live')?.className).toContain('is-live');
      expect(bar?.state === 'running' || bar?.state === 'starting').toBe(true);
    },
  );
});
