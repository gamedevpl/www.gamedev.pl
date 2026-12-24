// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioBuildBanner } from './StudioBuildBanner.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';

const GAME = { token: 'tok', slug: 'neon', title: 'Neon', lastKnownStatus: 'building' } as unknown as StudioShelfGame;
const BUILD = { version: 'v3', createdAt: '2026-12-22T10:00:00.000Z', mode: 'preview', finishedInMs: 180_000 };

async function rowsFor(over: object): Promise<{ rows: (string | undefined)[]; text: string }> {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  const status = { status: 'building', slug: 'neon', builder: 'platform', jobId: 2, ...over } as SubmissionStatus;
  const host = document.body.appendChild(document.createElement('div'));
  const snapshot = deriveStudioPublishSnapshot({ game: GAME, status, userHandle: 'ada', mode: 'build' });
  await act(async () =>
    createRoot(host).render(
      <StudioBuildBanner
        game={GAME}
        status={status}
        token="tok"
        snapshot={snapshot}
        onSwitchToPlatform={vi.fn(async () => {})}
        onSendErrorsToOwnAgent={vi.fn()}
        onFixWithAssistant={vi.fn()}
        onAbandoned={vi.fn()}
        onRetried={vi.fn()}
      />,
    ),
  );
  expect(snapshot.kind).toBe('building');
  const rows = Array.from(host.querySelectorAll<HTMLElement>('.studio-progress-row')).map((row) => row.dataset.testid);
  return { rows, text: host.textContent ?? '' };
}

describe('StudioBuildBanner progress', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('claims no check while the agent still works on a new round', async () => {
    const { rows, text } = await rowsFor({ recentBuilds: [{ ...BUILD, jobId: 1, verdict: 'red' }] });
    expect(rows).toEqual(['studio-agent-progress']);
    expect(text).not.toContain('Check');
    expect(text).not.toContain('min');
    // The fix is already under way, so nothing offers it again.
    expect(text).not.toContain('Fix');
  });

  it('shows only the check once a version of this round is delivered', async () => {
    const { rows, text } = await rowsFor({
      recentBuilds: [{ ...BUILD, jobId: 2, verdict: 'pending', total: 12 }],
      gateProgress: { lane: 'preview', stage: 'trace', index: 5, total: 12, at: '2026-12-22T10:02:00.000Z' },
    });
    expect(rows).toEqual(['studio-gate-progress']);
    expect(text).toContain('Check');
  });

  it('keeps the plan beside a running check', async () => {
    const { rows } = await rowsFor({
      recentBuilds: [{ ...BUILD, jobId: 2, verdict: 'pending', total: 12 }],
      progress: {
        headSha: 'a',
        commits: [],
        revisions: [],
        checklist: [
          { text: 'Rain', checked: true },
          { text: 'Sound', checked: false },
        ],
      },
    });
    expect(rows).toEqual(['studio-agent-progress', 'studio-gate-progress']);
  });
});
