import type { Firestore, Transaction } from '@google-cloud/firestore';
import {
  embeddedProducts,
  releaseMarkets,
  storeProductUrl,
  storeProductId,
  type ListingMode,
  type StoreListing,
  type StoreRelease,
  type StoreUrls,
} from '@gamedevpl/contract';

export interface ReleaseLaunch {
  url: string;
  startedAt: number;
  startedBy: string;
  audience: number;
}
export const releaseKey = ({ slug, store }: Pick<StoreRelease, 'slug' | 'store'>) => slug + '.' + store;
export function releaseTarget(key: string): StoreRelease | null {
  const [slug, market, ...rest] = key.split('.');
  const store = releaseMarkets.find((x) => x === market);
  if (!slug || slug.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || rest.length || !store) return null;
  const title = slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  return { slug, store, title };
}
export function defaultListing(key: string): StoreListing {
  const item = releaseTarget(key);
  const embedded = item && embeddedProducts[item.slug]?.[item.store];
  if (embedded) return { mode: 'available', url: embedded, proposal: null, revision: 0 };
  return { mode: 'hidden', revision: 0, proposal: null, url: null };
}
// `via`: 'app' when the change came from the gamedev.pl Studio app, for the audit trail.
type Edit = { by: string; at: number; revision: number; via?: 'app' } & (
  | { action: 'edit'; mode: ListingMode; url: string | null }
  | { action: 'approve'; mode: 'upcoming' | 'available'; url: string; productId: string }
  | { action: 'reject' }
);
interface Audit extends StoreListing {
  action: Edit['action'] | 'launch';
  at: number;
  by: string;
  via?: 'app';
}
interface RecordWithHistory extends StoreListing {
  history: Audit[];
}
export interface PublishedListings {
  markets?: StoreRelease['store'][];
  storeUrls?: StoreUrls;
  wishlistUrls?: StoreUrls;
  awaitingRelease?: StoreRelease['store'][];
}
function apply(key: string, current: StoreListing, change: Edit): StoreListing | null {
  const item = releaseTarget(key);
  if (!item || !change.by || change.revision !== current.revision || current.mode === 'available') return null;
  const revision = current.revision + 1;
  if (change.action === 'reject') return current.proposal ? { ...current, revision, proposal: null } : null;
  const { url, mode } = change;
  if (url !== null && (!url || storeProductUrl(item.store, url) !== url)) return null;
  if (change.action === 'approve') {
    const p = current.proposal;
    if (!url || !change.productId || storeProductId(item.store, url) !== change.productId) return null;
    if (p ? p.url !== url || p.mode !== mode : current.mode === 'hidden') return null;
    return { revision, url, mode, proposal: null };
  }
  if (mode === 'hidden') return url ? null : { revision, mode, url: null, proposal: null };
  if (!url) return mode === 'upcoming' ? { revision, mode, url: null, proposal: null } : null;
  // A proposal cannot replace an approved URL or publish a live product.
  return { revision, mode: mode === 'upcoming' ? 'upcoming' : current.mode, url: current.url, proposal: { mode, url } };
}

export class StoreListingStore {
  private records = new Map<string, RecordWithHistory>();
  protected started = new Map<string, ReleaseLaunch>();
  constructor(protected readonly db?: Firestore) {}
  protected hasPendingInMemory(_key: string) {
    return false;
  }
  protected async record(key: string, tx?: Transaction): Promise<RecordWithHistory> {
    const ref = this.db?.collection('storeListings').doc(key);
    const data = ref
      ? ((await (tx ? tx.get(ref) : ref.get())).data() as RecordWithHistory | undefined)
      : this.records.get(key);
    return data ?? { ...defaultListing(key), history: [] };
  }
  protected currentMemory(key: string) {
    return this.records.get(key) ?? defaultListing(key);
  }
  async listing(key: string, tx?: Transaction): Promise<StoreListing> {
    const { mode, revision, url, proposal } = await this.record(key, tx);
    return { mode, revision, url, proposal };
  }
  async history(key: string) {
    return (await this.record(key)).history;
  }
  async targets() {
    const keys = this.db
      ? (await this.db.collection('storeListings').select().get()).docs.map((d) => d.id)
      : [...this.records.keys()];
    return keys.flatMap((key) => releaseTarget(key) ?? []);
  }
  async updateListing(key: string, change: Edit): Promise<StoreListing | null> {
    if (!releaseTarget(key)) return null;
    const run = async (tx?: Transaction) => {
      const db = this.db;
      if (tx && db) {
        const ref = db.collection('storeReleases').doc(key);
        if ((await tx.get(ref)).exists) return null;
        if (
          change.action === 'edit' &&
          change.mode === 'hidden' &&
          !(await tx.get(ref.collection('pending').limit(1))).empty
        )
          return null;
      } else if (
        this.started.has(key) ||
        (change.action === 'edit' && change.mode === 'hidden' && this.hasPendingInMemory(key))
      )
        return null;
      const previous = tx
        ? await this.record(key, tx)
        : (this.records.get(key) ?? { ...defaultListing(key), history: [] });
      const current = {
        mode: previous.mode,
        revision: previous.revision,
        url: previous.url,
        proposal: previous.proposal,
      };
      const next = apply(key, current, change);
      if (!next) return null;
      const event: Audit = {
        ...next,
        action: change.action,
        at: change.at,
        by: change.by,
        ...(change.via ? { via: change.via } : {}),
      };
      const saved = { ...next, history: [event, ...previous.history].slice(0, 20) };
      if (tx && db) {
        const ref = db.collection('storeListings').doc(key);
        tx.set(ref, saved);
        tx.set(ref.collection('history').doc(String(next.revision)), event);
      } else this.records.set(key, saved);
      return next;
    };
    return this.db ? this.db.runTransaction(run) : run();
  }
  async launches(): Promise<Map<string, ReleaseLaunch>> {
    if (!this.db) return new Map(this.started);
    const docs = await this.db.collection('storeReleases').get();
    return new Map(docs.docs.map((d) => [d.id, d.data() as ReleaseLaunch]));
  }
  async published(slug: string): Promise<PublishedListings> {
    const launches = await this.launches();
    const listings = await Promise.all(
      releaseMarkets.map(async (store) => {
        const key = releaseKey({ slug, store });
        return { store, current: await this.listing(key), launched: launches.get(key) };
      }),
    );
    const storeUrls: StoreUrls = {},
      wishlistUrls: StoreUrls = {};
    const markets: StoreRelease['store'][] = [],
      awaitingRelease: StoreRelease['store'][] = [];
    for (const { store, current, launched } of listings) {
      if (embeddedProducts[slug]?.[store]) continue;
      if (!launched && current.mode === 'hidden') continue;
      if (!launched && current.mode === 'available') awaitingRelease.push(store);
      markets.push(store);
      const url = storeProductUrl(store, launched?.url ?? current.url);
      if (url) (launched || current.mode === 'available' ? storeUrls : wishlistUrls)[store] = url;
    }
    return {
      ...(markets.length || listings.some((x) => x.current.revision) ? { markets } : {}),
      ...(Object.keys(storeUrls).length ? { storeUrls } : {}),
      ...(Object.keys(wishlistUrls).length ? { wishlistUrls } : {}),
      ...(awaitingRelease.length ? { awaitingRelease } : {}),
    };
  }
  async links(slug: string) {
    return (await this.published(slug)).storeUrls ?? {};
  }
  async launch(key: string, data: ReleaseLaunch, revision: number): Promise<boolean> {
    const item = releaseTarget(key);
    if (
      !item ||
      embeddedProducts[item.slug]?.[item.store] ||
      !data.startedBy ||
      !data.url ||
      storeProductUrl(item.store, data.url) !== data.url
    )
      return false;
    const matches = (s: StoreListing) => s.mode === 'available' && s.url === data.url && s.revision === revision;
    if (!this.db) {
      if (this.started.has(key) || !matches(this.currentMemory(key))) return false;
      this.started.set(key, { ...data });
      return true;
    }
    const ref = this.db.collection('storeReleases').doc(key);
    return this.db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists || !matches(await this.listing(key, tx))) return false;
      tx.set(ref, data);
      return true;
    });
  }
  async hasLaunched(key: string) {
    return this.db ? (await this.db.collection('storeReleases').doc(key).get()).exists : this.started.has(key);
  }
}
