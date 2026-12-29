// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/index.js';
import { StudioPlayReview } from './StudioPlayReview.js';
import type { useStageFeedback } from './useStageFeedback.js';

let root: Root;
let host: HTMLElement;
const find = (id: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const show = (over: { askToKeep?: boolean; note?: string; onClose?: () => void }) =>
  act(async () =>
    root.render(
      <StudioPlayReview
        token="tok"
        number={2}
        askToKeep={over.askToKeep ?? true}
        feedback={
          {
            noteText: over.note ?? '',
            trimmedNote: over.note ?? '',
            setNoteText: vi.fn(),
            setSendState: vi.fn(),
            sendState: 'idle',
          } as unknown as ReturnType<typeof useStageFeedback>
        }
        journalAttachment={{} as Parameters<typeof StudioPlayReview>[0]['journalAttachment']}
        journalEnabled={false}
        onKeep={vi.fn()}
        onResume={vi.fn()}
        onClose={over.onClose ?? vi.fn()}
      />,
    ),
  );

describe('StudioPlayReview', () => {
  it('can be left without an answer, on both steps', async () => {
    const onClose = vi.fn();
    await show({ onClose });
    await act(async () => find('studio-review-not-now')!.click());
    await act(async () => find('studio-review-not-yet')!.click());
    await act(async () => find('studio-review-not-now')!.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('says why a very short note cannot be sent', async () => {
    await show({ askToKeep: false, note: 'too hard' });
    expect(find('studio-review-send')!.disabled).toBe(true);
    expect(host.querySelector('.studio-review-more')).not.toBeNull();
    await show({ askToKeep: false, note: 'too hard on the bridge' });
    expect(host.querySelector('.studio-review-more')).toBeNull();
  });
});
