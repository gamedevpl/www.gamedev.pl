// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { ActivityEntry } from './buildActivityFeed.js';
import { DraftReport } from './DraftReport.js';
import { StudioPriorRounds } from './StudioPriorRounds.js';
import { ThreadTurn } from './ThreadTurn.js';
import type { PriorRoundEntry, PriorRoundHistory } from '../../submissionApi.js';

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

beforeEach(async () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18n.changeLanguage('en');
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const click = (selector: string) =>
  act(async () => {
    container.querySelector<HTMLButtonElement>(selector)!.click();
  });

const sentBody = () => JSON.parse(fetchMock.mock.calls[0]![1].body as string) as Record<string, string>;

describe('DraftReport', () => {
  it('reports an AI message with a bounded quote and no note', async () => {
    await act(async () => root.render(<DraftReport token="tok" reply={'x'.repeat(1200)} />));
    await click('.draft-report-toggle');
    await click('.primary-btn');

    expect(fetchMock.mock.calls[0]![0]).toBe('/api/submissions/tok/report');
    expect(sentBody()).toEqual({ reason: 'other', note: '', reply: 'x'.repeat(1000) });
    expect(container.querySelector('.feedback-sent')).not.toBeNull();
  });

  it('asks for a note before reporting a whole draft', async () => {
    await act(async () => root.render(<DraftReport token="tok" menu />));
    await click('.report-btn');
    expect(container.querySelector<HTMLButtonElement>('.primary-btn')!.disabled).toBe(true);

    await act(async () => {
      const field = container.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, ' bad title ');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('.primary-btn');
    expect(sentBody()).toEqual({ reason: 'other', note: 'bad title' });
  });

  it('keeps the form open and explains a rate limit', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ error: 'slow down' }) });
    await act(async () => root.render(<DraftReport token="tok" reply="hi" />));
    await click('.draft-report-toggle');
    await click('.primary-btn');
    expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/try again later/i);
    expect(container.querySelector('.draft-report-form')).not.toBeNull();
  });

  it('appears on AI turns and never on the creator’s own', async () => {
    const turn = (kind: string) =>
      act(async () =>
        root.render(
          <ThreadTurn
            token="tok"
            entry={{ kind, at: 1, text: 'hello' } as ActivityEntry}
            broken={[]}
            onBroken={() => {}}
            onZoom={() => {}}
          />,
        ),
      );
    await turn('revision');
    expect(container.querySelector('.draft-report')).toBeNull();
    await turn('media');
    expect(container.querySelector('.draft-report')).toBeNull();
    await turn('studio');
    expect(container.querySelector('.draft-report')).not.toBeNull();
  });

  it('reaches AI messages from earlier rounds under the live token', async () => {
    const entry = (over: Partial<PriorRoundEntry>) =>
      ({ kind: 'revision', createdAt: '2026-12-29T00:00:00.000Z', text: 'make it rain', ...over }) as PriorRoundEntry;
    const round = {
      id: 'r1',
      createdAt: '2026-12-28T00:00:00.000Z',
      entries: [entry({}), entry({ origin: 'studio', text: 'Rain added.' })],
    } as PriorRoundHistory;
    await act(async () => root.render(<StudioPriorRounds token="live" slug="sky-dodge" rounds={[round]} />));
    expect(container.querySelectorAll('.draft-report-toggle')).toHaveLength(1);
    await click('.draft-report-toggle');
    await click('.primary-btn');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/submissions/live/report');
    expect(sentBody()).toMatchObject({ reply: 'Rain added.' });
  });
});
