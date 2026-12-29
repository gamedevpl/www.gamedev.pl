type Opener = Pick<Window, 'open'> & { location: Pick<Location, 'assign'> };

/**
 * Opens an outside page (store, TikTok Mini, video) in a new tab.
 *
 * Landing taps reach the page as MessagePort messages, outside the tap itself,
 * and iOS Safari then blocks window.open as a popup. When that happens the page
 * goes to the URL in this tab instead, so the tap is never lost; on a phone the
 * store or TikTok link opens its app anyway.
 *
 * The new tab is opened without the `noopener` feature because with it
 * window.open always returns null and a blocked popup cannot be told apart;
 * the opener link is cut by hand instead.
 */
export function openOutside(url: string, win: Opener = window): void {
  const opened = win.open(url, '_blank');
  if (opened) {
    opened.opener = null;
    return;
  }
  win.location.assign(url);
}
