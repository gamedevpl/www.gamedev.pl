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
