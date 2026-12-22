// Store pages a game may offer: docs/security-model.md, "Store links".
export interface GameLink {
  store: string;
  url: string;
}

interface Store {
  name: string;
  // Rebuilds the address, so nothing else in it survives.
  page(url: URL): string | null;
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];
const UTM_VALUE = /^[\w-]{1,40}$/;

const STORES: Readonly<Record<string, Store>> = {
  'store.steampowered.com': {
    name: 'Steam',
    page: ({ pathname }) => {
      const id = /^\/app\/(\d{1,10})(?:\/|$)/.exec(pathname)?.[1];
      return id ? `/app/${id}/` : null;
    },
  },
  'store.epicgames.com': {
    name: 'Epic Games Store',
    page: ({ pathname }) => /^(?:\/[a-z]{2}(?:-[A-Z]{2})?)?\/p\/[a-z0-9-]{1,80}$/.exec(pathname)?.[0] ?? null,
  },
  'apps.apple.com': {
    name: 'App Store',
    page: ({ pathname }) => {
      const [, country = '', id] = /^(\/[a-z]{2})?\/app\/(?:[^/]+\/)?id(\d{1,12})$/.exec(pathname) ?? [];
      return id ? `${country}/app/id${id}` : null;
    },
  },
  'play.google.com': {
    name: 'Google Play',
    page: ({ pathname, searchParams }) => {
      const id = searchParams.get('id') ?? '';
      return pathname === '/store/apps/details' && /^[\w.]{1,100}$/.test(id) ? `/store/apps/details?id=${id}` : null;
    },
  },
};

// A game page on a known store, rebuilt; else null.
export function gameLink(raw: unknown): GameLink | null {
  if (typeof raw !== 'string' || raw.length > 512) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!Object.hasOwn(STORES, url.hostname)) return null;
  const store = STORES[url.hostname]!;
  const page = store.page(url);
  if (page === null) return null;
  const target = new URL(page, `https://${url.hostname}`);
  for (const key of UTM_KEYS) {
    const value = url.searchParams.get(key);
    if (value !== null && UTM_VALUE.test(value)) target.searchParams.set(key, value);
  }
  return { store: store.name, url: target.href };
}

// Store link prompt: shown, then its outcome. No address.
export const GAME_LINK_STEPS = ['requested', 'opened', 'dismissed', 'failed', 'rejected'] as const;
export type GameLinkStep = (typeof GAME_LINK_STEPS)[number];
