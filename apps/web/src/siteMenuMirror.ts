// The player menu as data, for games that draw it.
export interface SiteMenuItem {
  id: string;
  label: string;
  // The current choice, such as the game language.
  value?: string;
  on?: boolean;
  disabled?: boolean;
}

export interface SiteMenu {
  title: string;
  author: string;
  label: string;
  items: SiteMenuItem[];
}

// The rendered menu stays the only list; these name its rows.
const ROWS: ReadonlyArray<[id: string, selector: string]> = [
  ['vote', '.vote-btn'],
  ['how-to-play', '.howto-menu'],
  ['language', '.theater-language'],
  ['mic', '.mic-menu'],
  ['sound', '.sound-menu'],
  ['fullscreen', '.fullscreen-menu'],
  ['propose', '.propose-change-btn'],
  ['feedback', '.feedback-btn'],
  ['share', '.share-btn'],
  ['report', '.report-btn'],
  ['exit', '.theater-exit-item'],
];
const FORMS = '.feedback-popover, .report-popover';

function rowsOf(panel: Element): Map<string, HTMLElement> {
  const rows = new Map<string, HTMLElement>();
  const found = panel.querySelectorAll<HTMLElement>(`.theater-menu-item, ${ROWS.map(([, css]) => css).join(', ')}`);
  for (const element of found) {
    // The game draws these rows inside that very menu.
    if (element.matches('.theater-game-menu')) continue;
    const base = ROWS.find(([, css]) => element.matches(css))?.[0] ?? 'row';
    let id = base;
    for (let n = 2; rows.has(id); n += 1) id = `${base}-${n}`;
    rows.set(id, element);
  }
  return rows;
}

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

function describe(id: string, element: HTMLElement): SiteMenuItem {
  const select = element.querySelector('select');
  const label = text(element.querySelector('.btn-label')) || element.getAttribute('aria-label') || text(element);
  const pressed = element.getAttribute('aria-pressed');
  return {
    id,
    label,
    ...(select ? { value: text(select.selectedOptions[0]) } : {}),
    // Sound and mic labels already say on or off.
    ...(id === 'vote' ? { on: pressed === 'true' } : {}),
    ...((element as HTMLButtonElement).disabled ? { disabled: true } : {}),
  };
}

export function readSiteMenu(menu: Element | null): SiteMenu | null {
  const panel = menu?.querySelector('.theater-more-panel');
  const bar = menu?.closest('.game-theater-bar');
  if (!panel || !bar) return null;
  return {
    title: text(bar.querySelector('.theater-title-text')),
    author: text(bar.querySelector('.theater-author')),
    label: text(bar.querySelector('.own-shell-badge') ?? bar.querySelector('.theater-badge')),
    items: [...rowsOf(panel)].map(([id, element]) => describe(id, element)),
  };
}

// A touch counts as a tap only on release, after the message.
export async function hasFreshTap(): Promise<boolean> {
  const activation = navigator.userActivation;
  for (let waited = 0; activation && !activation.isActive; waited += 50) {
    if (waited >= 600) return false;
    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
  return true;
}

// Clicks one row; true once its form shows.
export async function runSiteMenuItem(menu: Element | null, id: string): Promise<boolean> {
  const panel = menu?.querySelector('.theater-more-panel');
  const element = panel ? rowsOf(panel).get(id) : undefined;
  if (!panel || !element) return false;
  const select = element.querySelector('select');
  if (select) {
    const values = [...select.options].filter((option) => !option.disabled).map((option) => option.value);
    select.value = values[(values.indexOf(select.value) + 1) % values.length]!;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return false;
  }
  // A plain row sits in the panel itself and owns no form.
  const widget = element.parentElement === panel ? null : element.parentElement;
  const own = widget?.querySelector(FORMS);
  // A form left open earlier must not share the panel.
  for (const form of panel.querySelectorAll(FORMS)) {
    if (form !== own) form.parentElement?.querySelector<HTMLElement>('[aria-expanded="true"]')?.click();
  }
  if (own) return true;
  element.click();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  return Boolean(widget?.querySelector(FORMS));
}
