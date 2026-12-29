import { describe, expect, it, vi } from 'vitest';
import { openOutside } from './openOutside.js';

function fakeWindow(opened: { opener: unknown } | null) {
  return { open: vi.fn(() => opened as Window | null), location: { assign: vi.fn() } };
}

describe('openOutside', () => {
  it('opens a new tab and cuts its opener link', () => {
    const tab = { opener: 'page' };
    const win = fakeWindow(tab);
    openOutside('https://www.tiktok.com/minis/abc', win);
    expect(win.open).toHaveBeenCalledWith('https://www.tiktok.com/minis/abc', '_blank');
    expect(tab.opener).toBeNull();
    expect(win.location.assign).not.toHaveBeenCalled();
  });

  it('goes to the page in this tab when the popup is blocked (iOS Safari)', () => {
    const win = fakeWindow(null);
    openOutside('https://play.google.com/store/apps/details?id=x', win);
    expect(win.location.assign).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=x');
  });
});
