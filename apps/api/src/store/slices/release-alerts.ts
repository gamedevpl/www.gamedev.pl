import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { STORE_RELEASES, storeProductUrl, type StoreRelease, type StoreUrls } from '@gamedevpl/contract';

export interface ReleaseLaunch {
  url: string;
  startedAt: number;
  startedBy: string;
  audience: number;
}

export interface ReleaseContact {
  email: string | null;
  push: { endpoint: string; keys: { auth: string; p256dh: string } } | null;
  locale: 'pl' | 'en';
}

export interface ReleaseAlert extends ReleaseContact {
  uid: string;
  id: string;
  created: number;
  due: number;
  attempts: number;
  lease: string | null;
}

export const releaseKey = ({ slug, store }: Pick<StoreRelease, 'slug' | 'store'>) => slug + '.' + store;
const subscriber = (uid: string) => createHash('sha256').update(uid).digest('hex');

// Keep contact details only while a reminder is pending.
export class ReleaseAlerts {
  private started = new Map<string, ReleaseLaunch>();

  async launches(): Promise<Map<string, ReleaseLaunch>> {
    if (!this.db) return new Map(this.started);
    const docs = await this.db.collection('storeReleases').get();
    return new Map(docs.docs.map((d) => [d.id, d.data() as ReleaseLaunch]));
  }

  async links(slug: string): Promise<StoreUrls> {
    const links: StoreUrls = {};
    const launches = await this.launches();
    for (const item of STORE_RELEASES) {
      if (item.slug !== slug) continue;
      const url = storeProductUrl(item.store, launches.get(releaseKey(item))?.url);
      if (url) links[item.store] = url;
    }
    return links;
  }

  async launch(key: string, data: ReleaseLaunch): Promise<boolean> {
    const target = STORE_RELEASES.find((item) => releaseKey(item) === key);
    if (!target || !data.startedBy || storeProductUrl(target.store, data.url) !== data.url || !data.url)
      throw Error('Invalid release');
    if (!this.db) {
      if (this.started.has(key)) return false;
      this.started.set(key, { ...data });
      return true;
    }
    const ref = this.db.collection('storeReleases').doc(key);
    return this.db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return false;
      tx.set(ref, data);
      return true;
    });
  }

  async hasLaunched(key: string) {
    return this.db ? (await this.db.collection('storeReleases').doc(key).get()).exists : this.started.has(key);
  }

  private memory = new Map<string, ReleaseAlert>();
  constructor(private readonly db?: Firestore) {}

  private queue(key: string) {
    return this.db!.collection('storeReleases').doc(key).collection('pending');
  }

  private async change(
    key: string,
    uid: string,
    edit: (row: ReleaseAlert | null) => ReleaseAlert | null,
    enrolling = false,
  ) {
    const id = subscriber(uid);
    const db = this.db;
    if (!db) {
      if (enrolling && this.started.has(key)) return null;
      const path = key + '/' + id;
      const next = edit(this.memory.get(path) ?? null);
      if (next) this.memory.set(path, next);
      else this.memory.delete(path);
      return next;
    }
    const ref = this.queue(key).doc(id);
    return db.runTransaction(async (tx) => {
      if (enrolling && (await tx.get(db.collection('storeReleases').doc(key))).exists) return null;
      if (enrolling && (await tx.get(db.collection('erasedAccounts').doc(uid))).exists) return null;
      const current = ((await tx.get(ref)).data() as ReleaseAlert | undefined) ?? null;
      const next = edit(current);
      if (next !== current) {
        if (next) tx.set(ref, next);
        else tx.delete(ref);
      }
      return next;
    });
  }

  async get(key: string, uid: string): Promise<ReleaseAlert | null> {
    const id = subscriber(uid);
    if (!this.db) return this.memory.get(key + '/' + id) ?? null;
    return ((await this.queue(key).doc(id).get()).data() as ReleaseAlert | undefined) ?? null;
  }

  async count(key: string): Promise<number> {
    if (!this.db) return [...this.memory.keys()].filter((k) => k.startsWith(key + '/')).length;
    return (await this.queue(key).count().get()).data().count;
  }

  async save(key: string, uid: string, contact: ReleaseContact, now: number) {
    return this.change(
      key,
      uid,
      (previous) =>
        previous ?? {
          ...contact,
          uid,
          id: randomUUID(),
          created: now,
          due: 0,
          attempts: 0,
          lease: null,
        },
      true,
    );
  }

  async cancel(key: string, uid: string) {
    await this.change(key, uid, () => null);
  }

  async erase(uid: string) {
    await Promise.all(STORE_RELEASES.map((item) => this.cancel(releaseKey(item), uid)));
  }

  async due(key: string, now: number, limit: number): Promise<ReleaseAlert[]> {
    if (!this.db)
      return [...this.memory.entries()]
        .filter(([path, row]) => path.startsWith(key + '/') && row.due <= now)
        .slice(0, limit)
        .map(([, row]) => row);
    const batch = await this.queue(key).where('due', '<=', now).limit(limit).get();
    return batch.docs.map((doc) => doc.data() as ReleaseAlert);
  }

  async claim(key: string, row: ReleaseAlert, now: number) {
    const lease = randomUUID();
    const next = await this.change(key, row.uid, (current) =>
      current?.id === row.id && current.due <= now
        ? { ...current, lease, due: now + 10 * 60_000, attempts: current.attempts + 1 }
        : current,
    );
    return next?.lease === lease ? next : null;
  }

  // Stale workers cannot overwrite cancellations or newer claims.
  async finish(key: string, row: ReleaseAlert, remaining: ReleaseContact | null, now: number) {
    await this.change(key, row.uid, (current) => {
      if (!current || current.lease !== row.lease || !row.lease) return current;
      if (!remaining) return null;
      return {
        ...current,
        ...remaining,
        lease: null,
        due: now + Math.min(3600_000, 120_000 * 2 ** Math.min(5, current.attempts - 1)),
      };
    });
  }
}
