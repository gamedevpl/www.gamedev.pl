// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return { ...actual, sealPreview: vi.fn(async () => ({ version: 'v4' })) };
});

describe('StudioBuildHistory seal targeting', () => {
  it('offers to seal only the newest preview build for the current jobId', async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const status: SubmissionStatus = {
      status: 'in_review',
      slug: 'neon',
      jobId: 1000058,
      canSeal: true,
      recentBuilds: [
        { version: 'v3', createdAt: new Date().toISOString(), mode: 'preview', verdict: 'green', jobId: 1000058 },
        {
          version: 'v2',
          createdAt: new Date(Date.now() - 30_000).toISOString(),
          mode: 'publish',
          verdict: 'red',
          jobId: 1000058,
        },
        {
          version: 'v1',
          createdAt: new Date(Date.now() - 60_000).toISOString(),
          mode: 'preview',
          verdict: 'green',
          jobId: 1000058,
        },
      ],
    };
    await act(async () => {
      root.render(<StudioBuildHistory status={status} token="tok" />);
    });
    const summaries = host.querySelectorAll('.studio-build-history-summary');
    await act(async () => {
      (summaries[0] as HTMLElement).click();
    });
    expect(host.querySelector('[data-testid="build-details-v3"]')?.querySelector('.is-seal')).not.toBeNull();
    await act(async () => {
      (host.querySelectorAll('.studio-build-history-summary')[2] as HTMLElement).click();
    });
    expect(host.querySelector('[data-testid="build-details-v1"]')?.querySelector('.is-seal')).toBeNull();
    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
