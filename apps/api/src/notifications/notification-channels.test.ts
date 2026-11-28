import { describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { InMemoryStore } from '../store/in-memory.js';
import { ConsoleMailer } from './mailer.js';
import { channelAllowed, notificationGroup, toStoredPatch } from './notification-channels.js';
import { emitOperatorAlert, emitSubmissionNotification } from './notify.js';

const sessionSecret = 'dev-session-secret-change-me';
const auth = (uid: string) => ({ cookie: `${SESSION_COOKIE_NAME}=${mintSessionToken(uid, sessionSecret)}` });

describe('notification channel helpers', () => {
  it('maps types onto groups', () => {
    expect(notificationGroup({ type: 'submission.building' })).toBe('builds');
    expect(notificationGroup({ type: 'submission.building', params: { builder: 'self' } })).toBe('selfBuilds');
    expect(notificationGroup({ type: 'submission.published', params: { builder: 'self' } })).toBe('results');
    expect(notificationGroup({ type: 'transfer.offered' })).toBe('collab');
    expect(notificationGroup({ type: 'operator.build_failed' })).toBe('opBuilds');
    expect(notificationGroup({ type: 'operator.build_failed', params: { own: '1' } })).toBe('opOwn');
    expect(notificationGroup({ type: 'operator.waitlist_joined' })).toBe('opQueue');
    expect(notificationGroup({ type: 'creator.digest' })).toBeNull();
  });

  it('defaults to on and honours an explicit off', () => {
    expect(channelAllowed({}, { type: 'submission.building' }, 'email')).toBe(true);
    const user = { notificationChannels: { builds: { email: false } } };
    expect(channelAllowed(user, { type: 'submission.building' }, 'email')).toBe(false);
    expect(channelAllowed(user, { type: 'submission.building' }, 'push')).toBe(true);
    expect(channelAllowed(user, { type: 'submission.published' }, 'email')).toBe(true);
  });

  it('keeps self-built and own-game groups off until opted in', () => {
    const self = { type: 'submission.building' as const, params: { builder: 'self' } };
    expect(channelAllowed({}, self, 'email')).toBe(false);
    expect(channelAllowed({ notificationChannels: { selfBuilds: { email: true } } }, self, 'email')).toBe(true);
    expect(channelAllowed({}, { type: 'operator.review_ready', params: { own: '1' } }, 'push')).toBe(false);
  });

  it('keeps the digest on its own switch', () => {
    expect(channelAllowed({ digestOptOutAt: '2026-11-01' }, { type: 'creator.digest' }, 'push')).toBe(false);
  });

  it('stores a cell equal to its default as a reset', () => {
    expect(toStoredPatch({ builds: { email: false, push: true }, selfBuilds: { email: true, push: false } })).toEqual({
      builds: { email: false, push: null },
      selfBuilds: { email: true, push: null },
    });
  });

  it('patches cells independently in the store', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
    await store.setNotificationChannels('g:me', { builds: { email: false } });
    await store.setNotificationChannels('g:me', { results: { push: false } });
    expect((await store.getUser('g:me'))?.notificationChannels).toEqual({
      builds: { email: false },
      results: { push: false },
    });
    await store.setNotificationChannels('g:me', { builds: { email: null } });
    expect((await store.getUser('g:me'))?.notificationChannels).toEqual({ results: { push: false } });
  });
});

describe('channel preferences route', () => {
  it('reads the full matrix and saves a partial change', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
    const app = await buildApp({ store, sessionSecret });

    const before = await app.inject({ method: 'GET', url: '/api/me/notification-preferences', headers: auth('g:me') });
    expect(before.json().channels.builds).toEqual({ email: true, push: true });

    const res = await app.inject({
      method: 'PUT',
      url: '/api/me/notification-preferences',
      headers: auth('g:me'),
      payload: { channels: { builds: { email: false } } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().channels.builds).toEqual({ email: false, push: true });
    expect(res.json().channels.results).toEqual({ email: true, push: true });
    expect(res.json().channels.selfBuilds).toEqual({ email: false, push: false });
    expect((await store.getUser('g:me'))?.notificationChannels).toEqual({ builds: { email: false } });

    const bad = await app.inject({
      method: 'PUT',
      url: '/api/me/notification-preferences',
      headers: auth('g:me'),
      payload: { channels: { nope: { email: false } } },
    });
    expect(bad.statusCode).toBe(400);
    await app.close();
  });

  it('survives a re-login', async () => {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:me' });
    await store.setNotificationChannels('g:me', { builds: { email: false } });
    await store.upsertUser({ uid: 'g:me', email: 'me@example.com' });
    expect((await store.getUser('g:me'))?.notificationChannels).toEqual({ builds: { email: false } });
  });
});

describe('sending respects channel preferences', () => {
  const setup = async () => {
    const store = new InMemoryStore();
    const mailer = new ConsoleMailer(() => {});
    await store.upsertUser({ uid: 'g:me', email: 'me@example.com' });
    await store.upsertUser({ uid: 'g:op', email: 'op@example.com' });
    const deps = { store, mailer, appBaseUrl: 'https://www.gamedev.pl', unsubscribeSecret: 'secret' };
    return { store, mailer, deps };
  };

  it('skips the building email but keeps the in-app row and other mail', async () => {
    const { store, mailer, deps } = await setup();
    await store.setNotificationChannels('g:me', { builds: { email: false } });
    const base = { uid: 'g:me', jobId: 7, gameTitle: 'Sky', statusToken: 'tok' };

    await emitSubmissionNotification(deps, { ...base, type: 'submission.building' });
    expect(await store.listNotifications('g:me')).toHaveLength(1);
    expect(mailer.sent).toHaveLength(0);

    await emitSubmissionNotification(deps, { ...base, type: 'submission.published', slug: 'sky' });
    expect(mailer.sent).toHaveLength(1);
  });

  it('emails a self-built round once the creator opts in', async () => {
    const { store, mailer, deps } = await setup();
    await store.setNotificationChannels('g:me', { selfBuilds: { email: true } });
    const event = { uid: 'g:me', jobId: 8, gameTitle: 'Sky', statusToken: 'tok', selfBuilt: true };
    await emitSubmissionNotification(deps, { ...event, type: 'submission.building' });
    expect(mailer.sent).toHaveLength(1);
  });

  it('mails an operator about their own game once they opt in', async () => {
    const { store, mailer, deps } = await setup();
    await store.setNotificationChannels('g:op', { opOwn: { email: true }, opBuilds: { email: false } });
    const alert = {
      id: 'op-10-review_ready',
      kind: 'review_ready' as const,
      jobId: 10,
      title: 'Sky',
      ownerUid: 'g:op',
      slug: 'sky',
      since: '2026-11-28T10:00:00Z',
    };
    await emitOperatorAlert({ ...deps, adminUids: ['g:op'] }, alert);
    expect(mailer.sent.map((m) => m.to)).toEqual(['op@example.com']);
  });

  it('lets an operator mute build-alert email', async () => {
    const { store, mailer, deps } = await setup();
    await store.setNotificationChannels('g:op', { opBuilds: { email: false } });
    const alert = {
      id: 'op-9-build_failed',
      kind: 'build_failed' as const,
      jobId: 9,
      title: 'Sky',
      ownerUid: 'g:someone',
      slug: 'sky',
      since: '2026-11-28T10:00:00Z',
    };

    const { created } = await emitOperatorAlert({ ...deps, adminUids: ['g:op', 'g:me'] }, alert);
    expect(created).toBe(2);
    expect(mailer.sent.map((m) => m.to)).toEqual(['me@example.com']);
  });
});
