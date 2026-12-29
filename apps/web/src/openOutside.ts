type Opener = Pick<Window, 'open'> & { location: Pick<Location, 'assign'> };

export function openOutside(url: string, win: Opener = window): void {
  const opened = win.open(url, '_blank');
  if (opened) {
    opened.opener = null;
    return;
  }
  win.location.assign(url);
}
