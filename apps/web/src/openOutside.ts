type Opener = Pick<Window, 'open' | 'setTimeout'> & {
  location: Pick<Location, 'assign'>;
  navigator: { userActivation?: Pick<UserActivation, 'isActive'> };
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
};

// Time an iPhone may take to switch to the app.
export const APP_SWITCH_MS = 2_000;

export function openOutside(url: string, win: Opener = window): void {
  const tapped = win.navigator.userActivation?.isActive !== false;
  const opened = win.open(url, '_blank');
  if (opened) {
    opened.opener = null;
    return;
  }
  if (!tapped) {
    win.location.assign(url);
    return;
  }
  // iOS can return null when an app took the link; opening again would start it twice.
  let left = win.document.visibilityState === 'hidden';
  const onChange = () => {
    if (win.document.visibilityState === 'hidden') left = true;
  };
  win.document.addEventListener('visibilitychange', onChange);
  win.setTimeout(() => {
    win.document.removeEventListener('visibilitychange', onChange);
    if (!left) win.location.assign(url);
  }, APP_SWITCH_MS);
}
