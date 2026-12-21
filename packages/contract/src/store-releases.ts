// New stores start closed to delivery until an operator launches them.
export const RELEASE_STORES = {
  appStore: 'App Store',
  googlePlay: 'Google Play',
  steam: 'Steam',
  epic: 'Epic Games Store',
} as const;

export type ReleaseStore = keyof typeof RELEASE_STORES;
export type StoreRelease = {
  slug: string;
  title: string;
  store: ReleaseStore;
};

const planned = (slug: string, title: string, stores: ReleaseStore[]): StoreRelease[] =>
  stores.map((store) => ({ slug, title, store }));

export const STORE_RELEASES: readonly StoreRelease[] = [
  ...planned('cozycraft', 'Cozycraft', ['appStore', 'googlePlay', 'epic', 'steam']),
  ...planned('trenchline-command', 'Trenchline Command', ['googlePlay', 'steam']),
  ...planned('winter-command', 'Winter Command', ['appStore', 'googlePlay', 'steam', 'epic']),
];

export function upcomingStores(slug: string): ReleaseStore[] {
  return STORE_RELEASES.filter((item) => item.slug === slug).map((item) => item.store);
}

export type StoreUrls = Partial<Record<ReleaseStore, string>>;

export function storeProductUrl(market: ReleaseStore, value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  const { hostname, pathname: pathName } = url;
  if (market === 'googlePlay') {
    if (
      hostname !== 'play.google.com' ||
      pathName !== '/store/apps/details' ||
      !/^\?id=[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(url.search)
    )
      return null;
    return url.href;
  }
  if (url.search) return null;
  if (
    market === 'steam' &&
    hostname === 'store.steampowered.com' &&
    /^\/app\/[1-9]\d*(?:\/[A-Za-z0-9_-]+)?\/?$/.test(pathName)
  )
    return url.href;
  if (
    market === 'appStore' &&
    hostname === 'apps.apple.com' &&
    /^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id[1-9]\d*\/?$/.test(pathName)
  )
    return url.href;
  if (
    market === 'epic' &&
    hostname === 'store.epicgames.com' &&
    /^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?p\/[A-Za-z0-9_-]+\/?$/.test(pathName)
  )
    return url.href;
  return null;
}

export const releaseMarkets = Object.keys(RELEASE_STORES) as ReleaseStore[];
export type ListingMode = 'hidden' | 'upcoming' | 'available';
export interface StoreProposal {
  mode: Exclude<ListingMode, 'hidden'>;
  url: string;
}
export interface StoreListing {
  revision: number;
  mode: ListingMode;
  url: string | null;
  proposal: StoreProposal | null;
}
export type StoreListings = Partial<Record<ReleaseStore, StoreListing>>;

// These shipped pages already have their own live store cards.
export const embeddedProducts: Readonly<Record<string, StoreUrls>> = {
  'trenchline-command': { appStore: 'https://apps.apple.com/app/id6848884967' },
  'neon-grand-prix': {
    appStore: 'https://apps.apple.com/app/neon-grand-prix/id6845205900',
    googlePlay: 'https://play.google.com/store/apps/details?id=pl.gamedev.games.neongrandprix',
  },
};

// Operators verify this ID against the store page.
export function storeProductId(store: ReleaseStore, value: string): string | null {
  const valid = storeProductUrl(store, value);
  if (!valid) return null;
  const url = new URL(valid);
  switch (store) {
    case 'googlePlay':
      return url.searchParams.get('id');
    case 'steam':
      return url.pathname.split('/')[2] ?? null;
    case 'appStore':
      return /\/id([0-9]+)\/?$/.exec(url.pathname)?.[1] ?? null;
    case 'epic':
      return url.pathname.split('/').filter(Boolean).at(-1) ?? null;
  }
}
