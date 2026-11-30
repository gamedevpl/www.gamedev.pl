import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { FirestoreStore, InMemoryStore, type Store } from '../platform/store.js';
import { fakeFirestore } from '../store/fake-firestore.js';
import { ConsoleMailer, type Mailer } from './mailer.js';
import { emitOperatorAlert } from './notify.js';
import { NoopPusher } from './pusher.js';

const uid = 'g:boss';
const sessionSecret = 'dev-session-secret-change-me';
const alert = {
  id: 'op-1000001-review_ready',
  kind: 'review_ready' as const,
  jobId: 1_000_001,
  title: 'Comet Courier',
  ownerUid: 'g:creator',
  since: '2026-07-30T11:00:00Z',
};

const stores = {
  InMemoryStore: () => {
    const store = new InMemoryStore();
    return () => store;
  },
  FirestoreStore: () => {
    const { db } = fakeFirestore();
    return () => new FirestoreStore(db);
  },
};

async function seedReviewReady(store: Store, jobId: number) {
  await store.createSubmission(jobId, alert.ownerUid, alert.title);
  await store.recordJobTransition(jobId, {
    to: 'ready_for_review',
    at: new Date().toISOString(),
    by: 'gate',
    reason: 'gate_green',
  });
}

async function buildSweepApp(store: Store, mailer: Mailer) {
  return buildApp({
    store,
    sessionSecret,
    adminUids: uid,
    submissionRoutes: {
      githubToken: 'token',
      submissionTokenSecret: 'submission-secret',
      gamesRepo: 'gamedevpl/www.gamedev.pl-games',
      githubClient: {
        getIssueState: async () => ({ state: 'open' }),
        findLinkedPR: async () => null,
        getGameSources: async () => null,
        getGameMedia: async () => null,
        getCatalog: async () => [],
      },
      internalAuthVerifier: { verify: async () => true },
      notifyMailer: mailer,
    },
  });
}

async function sweep(app: Awaited<ReturnType<typeof buildSweepApp>>) {
  const res = await app.inject({ method: 'POST', url: '/api/internal/notify-sweep' });
  expect(res.statusCode).toBe(200);
  return res.json();
}

describe.each(Object.entries(stores))('%s operator alert delivery', (_name, makeStoreFactory) => {
  it.each([
    ['clear all', { all: true }],
    ['dismiss by id', { ids: [alert.id] }],
  ])('does not replay a cleared alert after %s and a restart', async (_label, payload) => {
    const openStore = makeStoreFactory();
    const store = openStore();
    const mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid, email: 'boss@example.com' });
    await seedReviewReady(store, alert.jobId);

    const first = await buildSweepApp(store, mailer);
    try {
      expect(await sweep(first)).toMatchObject({ alerts: 1, alerted: 1 });
      expect(await store.listNotifications(uid)).toMatchObject([{ id: alert.id }]);
      expect(mailer.sent).toHaveLength(1);

      const clear = await first.inject({
        method: 'POST',
        url: '/api/notifications/clear',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` },
        payload,
      });
      expect(clear.statusCode).toBe(200);
      expect(await store.listNotifications(uid)).toEqual([]);
    } finally {
      await first.close();
    }

    const restartedStore = openStore();
    const restarted = await buildSweepApp(restartedStore, mailer);
    try {
      expect(await sweep(restarted)).toMatchObject({ alerts: 1, alerted: 0, alertsSkipped: 0 });
      expect(await restartedStore.listNotifications(uid)).toEqual([]);
      expect(mailer.sent).toHaveLength(1);
    } finally {
      await restarted.close();
    }

    const newAlert = { ...alert, jobId: 1_000_002, id: 'op-1000002-review_ready' };
    expect(await emitOperatorAlert({ store: restartedStore, mailer, adminUids: [uid] }, newAlert)).toEqual({
      created: 1,
    });
    expect(await restartedStore.listNotifications(uid)).toMatchObject([{ id: newAlert.id }]);
    expect(mailer.sent).toHaveLength(2);
  });

  it('creates one bell entry and sends email and push once across concurrent emits', async () => {
    const openStore = makeStoreFactory();
    const store = openStore();
    const mailer = new ConsoleMailer(() => {});
    const pusher = new NoopPusher();
    await store.upsertUser({ uid, email: 'boss@example.com' });
    await store.savePushSubscription(uid, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      keys: { auth: 'auth', p256dh: 'public-key' },
    });

    const deps = { mailer, pusher, adminUids: [uid] };
    const results = await Promise.all([
      emitOperatorAlert({ ...deps, store }, alert),
      emitOperatorAlert({ ...deps, store: openStore() }, alert),
    ]);
    expect(results.map(({ created }) => created).sort()).toEqual([0, 1]);
    expect(await store.listNotifications(uid)).toMatchObject([{ id: alert.id }]);
    expect(mailer.sent).toHaveLength(1);
    expect(pusher.sent).toHaveLength(1);
  });
});

describe('persisted operator alerts', () => {
  it('remembers a legacy bell entry without sending it again', async () => {
    const { db, docs } = fakeFirestore();
    const store = new FirestoreStore(db);
    const mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid, email: 'boss@example.com' });
    const legacy = {
      id: alert.id,
      type: 'operator.review_ready',
      createdAt: alert.since,
      readAt: null,
      emailedAt: null,
      titleKey: 'notifications.operator.review_ready.title',
      bodyKey: 'notifications.operator.review_ready.body',
      params: { title: alert.title },
      link: '/',
    };
    docs.set(`users/${uid}/notifications/${alert.id}`, legacy);

    expect(await emitOperatorAlert({ store, mailer, adminUids: [uid] }, alert)).toEqual({ created: 0 });
    expect(await store.listNotifications(uid)).toEqual([legacy]);
    expect(mailer.sent).toEqual([]);

    await store.deleteNotifications(uid, [alert.id]);
    const restartedStore = new FirestoreStore(db);
    expect(await emitOperatorAlert({ store: restartedStore, mailer, adminUids: [uid] }, alert)).toEqual({ created: 0 });
    expect(await restartedStore.listNotifications(uid)).toEqual([]);
    expect(mailer.sent).toEqual([]);
  });

  it('leaves the bell entry deleted when email finishes after dismissal', async () => {
    const { db, docs } = fakeFirestore();
    const store = new FirestoreStore(db);
    await store.upsertUser({ uid, email: 'boss@example.com' });
    const mailer = new ConsoleMailer(() => {});
    const send = mailer.send.bind(mailer);
    vi.spyOn(mailer, 'send').mockImplementation(async (message) => {
      await store.deleteNotifications(uid, [alert.id]);
      return send(message);
    });
    const logError = vi.fn();

    expect(await emitOperatorAlert({ store, mailer, logError, adminUids: [uid] }, alert)).toEqual({ created: 1 });
    expect(mailer.sent).toHaveLength(1);
    expect(docs.has(`users/${uid}/notifications/${alert.id}`)).toBe(false);
    expect(logError).not.toHaveBeenCalled();
  });
});
