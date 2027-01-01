import { RELEASE_STORES, storeProductUrl, type StoreRelease, publicGameSlug } from '@gamedevpl/contract';
import { releaseKey, releaseTarget, type ReleaseAlert } from '../store/slices/release-alerts.js';
import type { EmitDeps } from './notify.js';
import { createPusherFromEnv } from './pusher.js';

export function releaseMessage(item: StoreRelease, url: string, locale: 'pl' | 'en') {
  const pl = locale === 'pl';
  const market = RELEASE_STORES[item.store];
  // Polish needs another preposition and an ending here.
  const where = item.store === 'tiktok' ? 'na TikToku' : 'w ' + market;
  const subject = pl ? item.title + ' już ' + where + '!' : item.title + ' is now on ' + market + '!';
  const why = pl
    ? 'To jednorazowa wiadomość o premierze, na którą czekasz.'
    : 'This is the one-time launch reminder you requested.';
  return {
    subject,
    text: [subject, url, why].join('\n\n'),
    push: pl ? 'Gra jest już dostępna ' + where + '.' : 'Available now on ' + market + '.',
    link: '/games/' + publicGameSlug(item.slug),
  };
}

async function deliver(deps: EmitDeps, item: StoreRelease, url: string, row: ReleaseAlert, now: number) {
  const { store } = deps;
  const key = releaseKey(item);
  const close = () => store.releaseAlerts.finish(key, row, null, now);
  const user = await store.getUser(row.uid);
  if (user?.tier === 'blocked' || (await store.getAccountErasure(row.uid))) return close();
  const market = RELEASE_STORES[item.store];
  const { subject, text, push: pushText, link } = releaseMessage(item, url, row.locale);
  if (user) {
    await store.createNotification(row.uid, {
      id: 'release-' + key,
      type: 'game.store_release',
      titleKey: 'notifications.game.store_release.title',
      bodyKey: 'notifications.game.store_release.body',
      params: { title: item.title, store: market },
      link,
      createdAt: new Date(now).toISOString(),
    });
  }
  let email = user?.emailUnsubscribedAt ? null : row.email;
  let push = row.push;
  if (email && deps.mailer && deps.mailer.name !== 'console') {
    try {
      await deps.mailer.send({ to: email, subject, text }, { idempotencyKey: 'store-release-' + row.id });
      email = null;
    } catch {
      // Retry only the undelivered channel.
    }
  }
  if (push && deps.pusher) {
    try {
      const result = await deps.pusher.send(push, {
        title: item.title,
        body: pushText,
        tag: 'release-' + key,
        url: new URL(link, deps.appBaseUrl || 'https://gamedev.pl').href,
      });
      if (result.outcome !== 'error') push = null;
    } catch {
      // A transient failure leaves the push pending.
    }
  }
  if (!email && !push) return close();
  deps.logError?.(new Error('Store release delivery incomplete'), key);
  // Bound retries to less than a day, including the final backoff.
  if (row.attempts >= 16) return close();
  await store.releaseAlerts.finish(key, row, { locale: row.locale, email, push }, now);
}

export async function deliverStoreReleases(deps: EmitDeps) {
  const now = deps.now?.() ?? Date.now();
  const alerts = deps.store.releaseAlerts;
  await alerts
    .expirePending(now)
    .catch(() => deps.logError?.(new Error('Store reminder cleanup failed'), 'store-releases'));
  const launches = await alerts.launches();
  const due = [...launches.keys()].flatMap((key) => releaseTarget(key) ?? []);
  if (!due.length) return;
  const pusher = deps.pusher ?? createPusherFromEnv();
  for (const item of due) {
    const url = storeProductUrl(item.store, launches.get(releaseKey(item))?.url);
    if (!url) continue;
    const key = releaseKey(item);
    const rows = await alerts.due(key, now, 25);
    for (let i = 0; i < rows.length; i += 3) {
      await Promise.all(
        rows.slice(i, i + 3).map(async (row) => {
          try {
            const claimed = await alerts.claim(key, row, now);
            if (claimed) await deliver({ ...deps, ...(pusher ? { pusher } : {}) }, item, url, claimed, now);
          } catch {
            deps.logError?.(new Error('Store release reminder could not be processed'), key);
          }
        }),
      );
    }
  }
}
