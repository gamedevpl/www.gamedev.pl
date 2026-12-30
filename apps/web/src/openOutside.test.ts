import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_SWITCH_MS, openOutside } from './openOutside.js';

const MINI = 'https://www.tiktok.com/minis/abc';

function fakeWindow(opened: { opener: unknown } | null, isActive?: boolean) {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const win = {
    open: vi.fn(() => opened as Window | null),
    location: { assign: vi.fn() },
    navigator: isActive === undefined ? {} : { userActivation: { isActive } },
    document: page as unknown as Document,
    setTimeout: ((run: () => void, ms: number) => setTimeout(run, ms)) as unknown as Window['setTimeout'],
  };
  const show = (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { win, show };
}

describe('openOutside', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('opens a new tab and cuts its opener link', () => {
    const tab = { opener: 'page' };
    const { win } = fakeWindow(tab, true);
    openOutside(MINI, win);
    vi.advanceTimersByTime(APP_SWITCH_MS);
    expect(win.open).toHaveBeenCalledWith(MINI, '_blank');
    expect(tab.opener).toBeNull();
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it('goes to the page in this tab when the popup is blocked without a tap', () => {
    const { win } = fakeWindow(null, false);
    openOutside(MINI, win);
    expect(win.location.assign).toHaveBeenCalledExactlyOnceWith(MINI);
  });

  it('opens the link once when an iPhone app took it, also after coming back', () => {
    const { win, show } = fakeWindow(null, true);
    openOutside(MINI, win);
    vi.advanceTimersByTime(700);
    show('hidden');
    show('visible');
    vi.advanceTimersByTime(APP_SWITCH_MS);
    expect(win.open).toHaveBeenCalledTimes(1);
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it.each([true, undefined])('falls back to this tab when nothing opened after a tap (%s)', (isActive) => {
    const { win } = fakeWindow(null, isActive);
    openOutside(MINI, win);
    expect(win.location.assign).not.toHaveBeenCalled();
    vi.advanceTimersByTime(APP_SWITCH_MS);
    expect(win.location.assign).toHaveBeenCalledExactlyOnceWith(MINI);
  });
});
