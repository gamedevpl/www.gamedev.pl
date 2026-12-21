import { createHash, randomUUID } from 'node:crypto';
import { releaseKey, StoreListingStore } from './store-listings.js';
export { releaseKey, releaseTarget, type ReleaseLaunch } from './store-listings.js';

const subscriber = (uid: string) => createHash('sha256').update(uid).digest('hex');
export const reminderLifetime = 365 * 86400_000;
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

export class ReleaseAlerts extends StoreListingStore {
  private memory = new Map<string, ReleaseAlert>();
  protected override hasPendingInMemory(key: string) {
    return [...this.memory.keys()].some((path) => path.startsWith(key + '/'));
  }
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
      if (enrolling && (this.started.has(key) || this.currentMemory(key).mode !== 'upcoming')) return null;
      const path = key + '/' + id;
      const next = edit(this.memory.get(path) ?? null);
      if (next) this.memory.set(path, next);
      else this.memory.delete(path);
      return next;
    }
    const ref = this.queue(key).doc(id);
    return db.runTransaction(async (tx) => {
      if (enrolling && (await tx.get(db.collection('storeReleases').doc(key))).exists) return null;
      if (enrolling && (await this.listing(key, tx)).mode !== 'upcoming') return null;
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
        previous && previous.created > now - reminderLifetime
          ? previous
          : {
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
    await Promise.all((await this.targets()).map((item) => this.cancel(releaseKey(item), uid)));
  }

  private nextExpiryCheck = 0;
  async expirePending(now: number) {
    if (now < this.nextExpiryCheck) return;
    const items = await this.targets();
    for (const item of items) await this.expire(releaseKey(item), now);
    this.nextExpiryCheck = now + 3600_000;
  }
  private async expire(key: string, now: number) {
    const cutoff = now - reminderLifetime;
    const rows = this.db
      ? (await this.queue(key).where('created', '<=', cutoff).limit(50).get()).docs.map(
          (doc) => doc.data() as ReleaseAlert,
        )
      : [...this.memory.entries()]
          .filter(([path, row]) => path.startsWith(key + '/') && row.created <= cutoff)
          .slice(0, 50)
          .map(([, row]) => row);
    await Promise.all(
      rows.map((row) =>
        this.change(key, row.uid, (current) => (current?.id === row.id && current.created <= cutoff ? null : current)),
      ),
    );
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
      current?.id === row.id && current.created <= now - reminderLifetime
        ? null
        : current?.id === row.id && current.due <= now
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
