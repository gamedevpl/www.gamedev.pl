import { createHash } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import type { StoredNotification, PushSubscriptionRecord } from '../records/notifications.js';

const ALREADY_EXISTS = 6;
const NOT_FOUND = 5;

export const OPERATOR_ALERTS_SENT_COLLECTION = 'operatorAlertsSent';

function isAlreadyExists(error: unknown): boolean {
  const candidate = error as { code?: number; message?: string } | null;
  if (candidate?.code === ALREADY_EXISTS) return true;
  return Boolean(candidate?.message?.includes('ALREADY_EXISTS'));
}

// Endpoint hash: stable id despite characters illegal in Firestore doc ids.
export function pushSubscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex');
}

export interface NotificationsStore {
  // Idempotent by id -- a repeat emit is a no-op, returns false.
  createNotification(
    uid: string,
    notification: Omit<StoredNotification, 'readAt' | 'emailedAt'> & { createdAt?: string },
  ): Promise<{ created: boolean; notification: StoredNotification }>;

  listNotifications(uid: string, opts?: { limit?: number }): Promise<StoredNotification[]>;

  markNotificationsRead(uid: string, ids: string[] | 'all'): Promise<void>;

  // Deletes by id, or all -- the bell's dismiss/clear action.
  deleteNotifications(uid: string, ids: string[] | 'all'): Promise<void>;

  // Stamp emailedAt after a successful send so retries don't re-send.
  markNotificationEmailed(uid: string, id: string, at?: string): Promise<void>;

  // Pending notification emails across users, optionally bounded by age.
  listPendingEmailNotifications(opts?: {
    limit?: number;
    createdAfter?: string;
  }): Promise<Array<{ uid: string; notification: StoredNotification }>>;

  // Upsert a browser push subscription (idempotent by endpoint).
  savePushSubscription(uid: string, subscription: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void>;

  // All push subscriptions for a user -- the fan-out target list.
  listPushSubscriptions(uid: string): Promise<PushSubscriptionRecord[]>;
  hasPushSubscription(uid: string, endpoint: string): Promise<boolean>;

  // Remove a subscription (client unsubscribe, or pruning a dead endpoint).
  deletePushSubscription(uid: string, endpoint: string): Promise<void>;
}

export class InMemoryNotificationsStore implements NotificationsStore {
  // Not private -- deleteAccountIdentity reaches across these (documented exception, see PR).
  notifications = new Map<string, Map<string, StoredNotification>>(); // uid -> (notificationId -> notification)
  pushSubs = new Map<string, Map<string, PushSubscriptionRecord>>(); // uid -> (endpoint-hash -> subscription)
  readonly operatorAlertsSent = new Map<string, Set<string>>();

  async createNotification(
    uid: string,
    notification: Omit<StoredNotification, 'readAt' | 'emailedAt'> & { createdAt?: string },
  ): Promise<{ created: boolean; notification: StoredNotification }> {
    const forUser = this.notifications.get(uid) ?? new Map<string, StoredNotification>();
    const existing = forUser.get(notification.id);
    const record: StoredNotification = existing ?? {
      id: notification.id,
      type: notification.type,
      createdAt: notification.createdAt ?? new Date().toISOString(),
      readAt: null,
      emailedAt: null,
      titleKey: notification.titleKey,
      bodyKey: notification.bodyKey,
      params: { ...notification.params },
      link: notification.link,
    };
    if (notification.type.startsWith('operator.')) {
      const sent = this.operatorAlertsSent.get(uid) ?? new Set<string>();
      if (sent.has(record.id)) return { created: false, notification: { ...record } };
      sent.add(record.id);
      this.operatorAlertsSent.set(uid, sent);
    }
    if (existing) return { created: false, notification: { ...existing } };
    forUser.set(record.id, record);
    this.notifications.set(uid, forUser);
    return { created: true, notification: { ...record } };
  }

  async listNotifications(uid: string, opts?: { limit?: number }): Promise<StoredNotification[]> {
    const forUser = this.notifications.get(uid);
    if (!forUser) return [];
    const sorted = Array.from(forUser.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const limited = opts?.limit ? sorted.slice(0, opts.limit) : sorted;
    return limited.map((n) => ({ ...n }));
  }

  async markNotificationsRead(uid: string, ids: string[] | 'all'): Promise<void> {
    const forUser = this.notifications.get(uid);
    if (!forUser) return;
    const now = new Date().toISOString();
    const targets = ids === 'all' ? Array.from(forUser.keys()) : ids;
    for (const id of targets) {
      const n = forUser.get(id);
      if (n && n.readAt === null) forUser.set(id, { ...n, readAt: now });
    }
  }

  async deleteNotifications(uid: string, ids: string[] | 'all'): Promise<void> {
    const forUser = this.notifications.get(uid);
    if (!forUser) return;
    if (ids === 'all') {
      forUser.clear();
      return;
    }
    for (const id of ids) forUser.delete(id);
  }

  async markNotificationEmailed(uid: string, id: string, at?: string): Promise<void> {
    const forUser = this.notifications.get(uid);
    const n = forUser?.get(id);
    if (n) forUser!.set(id, { ...n, emailedAt: at ?? new Date().toISOString() });
  }

  async listPendingEmailNotifications(opts?: {
    limit?: number;
    createdAfter?: string;
  }): Promise<Array<{ uid: string; notification: StoredNotification }>> {
    const limit = opts?.limit ?? 200;
    const pending: Array<{ uid: string; notification: StoredNotification }> = [];
    for (const [uid, rows] of this.notifications) {
      for (const notification of rows.values()) {
        if (notification.emailedAt !== null) continue;
        if (opts?.createdAfter && notification.createdAt < opts.createdAfter) continue;
        pending.push({ uid, notification: { ...notification } });
      }
    }
    pending.sort((a, b) => a.notification.createdAt.localeCompare(b.notification.createdAt));
    return pending.slice(0, limit);
  }

  async savePushSubscription(uid: string, subscription: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void> {
    const forUser = this.pushSubs.get(uid) ?? new Map<string, PushSubscriptionRecord>();
    forUser.set(pushSubscriptionId(subscription.endpoint), {
      endpoint: subscription.endpoint,
      keys: { ...subscription.keys },
      createdAt: new Date().toISOString(),
    });
    this.pushSubs.set(uid, forUser);
  }

  async hasPushSubscription(uid: string, endpoint: string) {
    return this.pushSubs.get(uid)?.has(pushSubscriptionId(endpoint)) ?? false;
  }

  async listPushSubscriptions(uid: string): Promise<PushSubscriptionRecord[]> {
    const forUser = this.pushSubs.get(uid);
    return forUser ? Array.from(forUser.values()).map((s) => ({ ...s, keys: { ...s.keys } })) : [];
  }

  async deletePushSubscription(uid: string, endpoint: string): Promise<void> {
    this.pushSubs.get(uid)?.delete(pushSubscriptionId(endpoint));
  }
}

export class FirestoreNotificationsStore implements NotificationsStore {
  constructor(private db: Firestore) {}

  private notificationRef(uid: string, id: string) {
    return this.db.collection('users').doc(uid).collection('notifications').doc(id);
  }

  async createNotification(
    uid: string,
    notification: Omit<StoredNotification, 'readAt' | 'emailedAt'> & { createdAt?: string },
  ): Promise<{ created: boolean; notification: StoredNotification }> {
    const docRef = this.notificationRef(uid, notification.id);
    const record: StoredNotification = {
      id: notification.id,
      type: notification.type,
      createdAt: notification.createdAt ?? new Date().toISOString(),
      readAt: null,
      emailedAt: null,
      titleKey: notification.titleKey,
      bodyKey: notification.bodyKey,
      params: notification.params,
      link: notification.link,
    };
    const markerRef = record.type.startsWith('operator.')
      ? this.db.collection('users').doc(uid).collection(OPERATOR_ALERTS_SENT_COLLECTION).doc(record.id)
      : null;
    const marker = { claimedAt: record.createdAt };
    try {
      if (markerRef) {
        const batch = this.db.batch();
        batch.create(markerRef, marker);
        batch.create(docRef, record);
        await batch.commit();
      } else {
        await docRef.create(record);
      }
      return { created: true, notification: record };
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
      if (markerRef) {
        // A legacy bell entry may have blocked the batch.
        await markerRef.create(marker).catch((markerError: unknown) => {
          if (!isAlreadyExists(markerError)) throw markerError;
        });
      }
      const snap = await docRef.get();
      const stored = snap.data() as StoredNotification | undefined;
      return { created: false, notification: stored ?? record };
    }
  }

  async listNotifications(uid: string, opts?: { limit?: number }): Promise<StoredNotification[]> {
    const query = this.db
      .collection('users')
      .doc(uid)
      .collection('notifications')
      .orderBy('createdAt', 'desc')
      .limit(opts?.limit ?? 20);
    const snap = await query.get();
    return snap.docs.map((d) => d.data() as StoredNotification);
  }

  async markNotificationsRead(uid: string, ids: string[] | 'all'): Promise<void> {
    const now = new Date().toISOString();
    const col = this.db.collection('users').doc(uid).collection('notifications');
    if (ids === 'all') {
      const unread = await col.where('readAt', '==', null).get();
      const batch = this.db.batch();
      unread.docs.forEach((d) => batch.update(d.ref, { readAt: now }));
      await batch.commit();
      return;
    }
    const batch = this.db.batch();
    ids.forEach((id) => batch.set(col.doc(id), { readAt: now }, { merge: true }));
    await batch.commit();
  }

  async deleteNotifications(uid: string, ids: string[] | 'all'): Promise<void> {
    const col = this.db.collection('users').doc(uid).collection('notifications');
    if (ids === 'all') {
      const snap = await col.get();
      if (snap.empty) return;
      const batch = this.db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      return;
    }
    if (ids.length === 0) return;
    const batch = this.db.batch();
    ids.forEach((id) => batch.delete(col.doc(id)));
    await batch.commit();
  }

  async markNotificationEmailed(uid: string, id: string, at?: string): Promise<void> {
    try {
      await this.notificationRef(uid, id).update({ emailedAt: at ?? new Date().toISOString() });
    } catch (error) {
      if ((error as { code?: number } | null)?.code !== NOT_FOUND) throw error;
    }
  }

  async listPendingEmailNotifications(opts?: {
    limit?: number;
    createdAfter?: string;
  }): Promise<Array<{ uid: string; notification: StoredNotification }>> {
    const limit = opts?.limit ?? 200;
    const createdAfter = opts?.createdAfter ?? '0000-01-01T00:00:00.000Z';
    const snap = await this.db
      .collectionGroup('notifications')
      .where('emailedAt', '==', null)
      .where('createdAt', '>=', createdAfter)
      .orderBy('createdAt', 'asc')
      .limit(limit)
      .get();
    const pending: Array<{ uid: string; notification: StoredNotification }> = [];
    for (const doc of snap.docs) {
      const uid = doc.ref.parent.parent?.id;
      if (!uid) continue;
      pending.push({ uid, notification: doc.data() as StoredNotification });
    }
    return pending;
  }

  private pushSubRef(uid: string, endpoint: string) {
    return this.db.collection('users').doc(uid).collection('pushSubscriptions').doc(pushSubscriptionId(endpoint));
  }

  async savePushSubscription(uid: string, subscription: Omit<PushSubscriptionRecord, 'createdAt'>): Promise<void> {
    const record: PushSubscriptionRecord = {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      createdAt: new Date().toISOString(),
    };
    await this.pushSubRef(uid, subscription.endpoint).set(record);
  }

  async hasPushSubscription(uid: string, endpoint: string) {
    return (await this.pushSubRef(uid, endpoint).get()).exists;
  }

  async listPushSubscriptions(uid: string): Promise<PushSubscriptionRecord[]> {
    const snap = await this.db.collection('users').doc(uid).collection('pushSubscriptions').get();
    return snap.docs.map((d) => d.data() as PushSubscriptionRecord);
  }

  async deletePushSubscription(uid: string, endpoint: string): Promise<void> {
    await this.pushSubRef(uid, endpoint).delete();
  }
}
