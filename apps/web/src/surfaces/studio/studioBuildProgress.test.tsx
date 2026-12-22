// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBarModel } from '../../buildBarModel.js';
import i18n from '../../i18n/index.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { StudioStageCard } from './StudioStageCard.js';

const hosts: Array<() => void> = [];
const t = (key: string) => i18n.t(key);

async function render(node: React.ReactElement) {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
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
  while (hosts.length) hosts.pop()!();
});

describe('build bar progress model', () => {
  const running = {
    status: 'building',
    phase: 'submitted',
    recentBuilds: [
      { version: 'v9', createdAt: '2026-08-21T17:40:00.000Z', mode: 'publish', verdict: 'pending', total: 12 },
    ],
    gateProgress: { lane: 'publish', stage: 'trace', index: 5, total: 12, at: '2026-08-21T17:42:00.000Z' },
  } as unknown as SubmissionStatus;

  it('sets progress from the stage index and grows as the gate advances', async () => {
    await i18n.changeLanguage('en');
    const at5 = buildBarModel(running, t);
    expect(at5?.fraction).toBeCloseTo(0.5, 2);
    expect(at5?.state).toBe('running');

    const later = { ...running, gateProgress: { ...running.gateProgress!, stage: 'accept', index: 8, total: 12 } };
    expect(buildBarModel(later as SubmissionStatus, t)?.fraction).toBeCloseTo(0.75, 2);
  });

  it('is indeterminate before the first stage', async () => {
    await i18n.changeLanguage('en');
    const starting = buildBarModel({ ...running, gateProgress: undefined } as SubmissionStatus, t);
    expect(starting?.fraction).toBeNull();
    expect(starting?.state).toBe('starting');
  });

  it('freezes a red build partway instead of filling', async () => {
    await i18n.changeLanguage('en');
    const red = {
      status: 'needs_changes',
      recentBuilds: [
        {
          version: 'v9',
          createdAt: '2026-08-21T17:40:00.000Z',
          mode: 'publish',
          verdict: 'red',
          failedIndex: 1,
          total: 12,
        },
      ],
    } as unknown as SubmissionStatus;
    const model = buildBarModel(red, t);
    expect(model?.state).toBe('red');
    expect(model?.fraction).toBeCloseTo(2 / 12, 2);
  });
});

// The window between delivery and the gate's first stage report.
describe('the stage card before the gate reports a stage', () => {
  const justDelivered = {
    status: 'building',
    phase: 'submitted',
    events: [
      { id: 'e1', text: 'Graphics pass: lit cities that dim when struck', createdAt: '2026-08-21T17:40:00.000Z' },
    ],
    recentBuilds: [
      { version: 'v9', createdAt: '2026-08-21T17:40:00.000Z', mode: 'publish', verdict: 'pending', total: 12 },
    ],
  } as unknown as SubmissionStatus;

  it('says it is checking, not that the agent is still writing', async () => {
    const host = await render(<StudioStageCard status={justDelivered} />);
    const text = host.textContent ?? '';

    expect(text).toContain('Checking the build.');
    expect(text).not.toContain('Graphics pass');
  });
});
