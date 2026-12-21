import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { FirestoreStore, InMemoryStore } from '../platform/store.js';
import { fakeFirestore } from '../store/fake-firestore.js';

const slug = 'test-game';
const date = '2026-03-01T10:00:00.000Z';
const tags = { utmSource: 'x', utmMedium: 'social', utmCampaign: 'spring' };
const sessionSecret = 'dev-session-secret-change-me';
const cookie = (uid: string) => ({ cookie: SESSION_COOKIE_NAME + '=' + mintSessionToken(uid, sessionSecret) });

for (const mode of ['firestore', 'memory']) {
  describe(mode + ' landing counters', () => {
    it('sums only requested UTC days and separates titles, tags and tabs', async () => {
      const store = mode === 'memory' ? new InMemoryStore() : new FirestoreStore(fakeFirestore().db);
      const stats = store.landingStats;
      await stats.configure(slug, 'add', tags);
      await stats.configure(slug, 'add', { utmSource: 'x' });
      await stats.record(slug, '2026-02-22', {}, ['views']);
      await stats.record(slug, '2026-02-23', tags, ['views', 'visits', 'scroll25']);
      await stats.record(slug, '2026-03-01', tags, ['views', 'plays']);
      await stats.record(slug, '2026-03-01', { utmSource: 'x' }, ['views', 'visits']);
      await stats.record('other-game', '2026-03-01', tags, ['views', 'plays']);
      const week = await stats.report(slug, 7, Date.parse(date));
      expect(week.totals).toMatchObject({ views: 3, visits: 2, scroll25: 1, scroll50: 0, plays: 1, notify: 0 });
      expect(week.daily).toHaveLength(7);
      expect(week.daily[0]).toEqual({ day: '2026-02-23', views: 1, visits: 1 });
      expect(week.daily[6]).toEqual({ day: '2026-03-01', views: 2, visits: 1 });
      expect(week.campaigns).toEqual([
        { ...tags, views: 2, visits: 1, plays: 1 },
        { utmSource: 'x', views: 1, visits: 1, plays: 0 },
      ]);
      expect((await stats.report(slug, 1, Date.parse(date))).totals.views).toBe(2);
      expect((await stats.report(slug, 30, Date.parse(date))).totals.views).toBe(4);
    });
    it('only credits registered labels for the exact game and tuple', async () => {
      const store = mode === 'memory' ? new InMemoryStore() : new FirestoreStore(fakeFirestore().db);
      const stats = store.landingStats;
      await stats.configure(slug, 'add', tags);
      expect(await stats.configure(slug, 'add', tags)).toEqual([tags]);
      await stats.record(slug, '2026-03-01', {}, ['views']);
      await stats.record(slug, '2026-03-01', { ...tags, utmCampaign: 'unapproved' }, ['views']);
      await stats.record(slug, '2026-03-01', { utmSource: tags.utmSource }, ['views']);
      await stats.record(slug, '2026-03-01', tags, ['views', 'plays']);
      await stats.record('other-game', '2026-03-01', tags, ['views']);
      expect(JSON.stringify(await stats.report('other-game', 1, Date.parse(date)))).not.toContain('spring');
      expect(await stats.configure(slug, 'remove', tags)).toEqual([]);
      await stats.record(slug, '2026-03-01', tags, ['views']);
      const report = await stats.report(slug, 1, Date.parse(date));
      expect(report.campaigns).toContainEqual({ views: 3, visits: 0, plays: 0, other: true });
      expect(report.campaigns).toContainEqual({ ...tags, views: 1, visits: 0, plays: 1 });
      expect(JSON.stringify(report)).not.toContain('unapproved');
    });
    it('keeps daily cardinality bounded and preserves untagged traffic and all totals', async () => {
      const stats = (mode === 'memory' ? new InMemoryStore() : new FirestoreStore(fakeFirestore().db)).landingStats;
      for (let i = 0; i < 32; i++) await stats.configure(slug, 'add', { utmSource: 'x', utmCampaign: 'post' + i });
      expect(await stats.configure(slug, 'add', tags)).toBeNull();
      for (let i = 0; i < 50; i++)
        await stats.record(slug, '2026-03-01', { utmSource: 'x', utmCampaign: 'post' + i }, ['views', 'plays']);
      await stats.record(slug, '2026-03-01', {}, ['views', 'visits']);
      const data = await stats.report(slug, 7, Date.parse(date));
      expect(data.campaigns).toContainEqual({ views: 1, visits: 1, plays: 0 });
      expect(data.campaigns.some((x) => x.other)).toBe(true);
      expect(data.campaigns.length).toBeLessThanOrEqual(14);
      expect(data.campaigns.reduce((sum, c) => sum + c.views, 0)).toBe(51);
      expect(data.totals.plays).toBe(50);
    });
  });
}

describe('landing metrics routes', () => {
  it('accepts public views through beta, drops invalid, reviewer and bot traffic and restricts reads', async () => {
    const store = new InMemoryStore();
    const owner = 'g:owner';
    await store.upsertUser({ uid: owner });
    await store.upsertUser({ uid: 'g:other' });
    await store.upsertUser({ uid: 'g:reviewer' });
    await store.ensureGameAccess(slug, owner, date, date);
    await store.setLandingPage(slug, true, 'g:operator');
    const app = await buildApp({
      store,
      sessionSecret,
      betaAllowedUids: [owner, 'g:other', 'g:reviewer'].join(','),
      reviewerUids: 'g:reviewer',
      publicPlaySlugs: slug,
      gamePageRoutes: {
        readPublishedLanding: async (s) => (s === slug ? '<!doctype html><html><body>ok</body></html>' : null),
      },
    });
    try {
      const payload = { slug, viewId: randomUUID(), tags, signals: ['views', 'visits'] };
      const post = (overrides: object = {}, headers: Record<string, string> = {}) =>
        app.inject({ method: 'POST', url: '/api/telemetry/landing', payload: { ...payload, ...overrides }, headers });
      const register = (uid: string, fields: object) =>
        app.inject({
          method: 'PUT',
          url: '/api/games/' + slug + '/landing/campaigns',
          headers: cookie(uid),
          payload: { action: 'add', tags: fields },
        });
      expect((await register('g:other', tags)).statusCode).toBe(403);
      expect((await register(owner, { utmSource: 'bad.url' })).statusCode).toBe(400);
      expect((await register(owner, { utmSource: '123456789' })).statusCode).toBe(400);
      expect((await register(owner, tags)).json()).toEqual({ registered: [tags] });
      expect((await post({ slug: 'other-game' })).json()).toEqual({ accepted: 0 });
      expect((await post({}, cookie('g:reviewer'))).json()).toEqual({ accepted: 0 });
      expect((await post({}, { 'user-agent': 'Googlebot' })).json()).toEqual({ accepted: 0 });
      expect((await post({ tags: { utmCampaign: 'person@example.com' } })).statusCode).toBe(400);
      expect((await post({ tags: { href: 'https://example.com' } })).statusCode).toBe(400);
      expect((await post({ signals: ['scroll42'] })).statusCode).toBe(400);
      expect((await post({ signals: ['visits'] })).statusCode).toBe(400);
      expect((await post({ uid: owner })).statusCode).toBe(400);
      expect((await post()).json()).toEqual({ accepted: 2 });
      expect((await post()).json()).toEqual({ accepted: 0 });
      expect((await post({ signals: ['scroll25', 'scroll25', 'plays'] })).json()).toEqual({ accepted: 2 });
      expect((await post({ viewId: randomUUID(), tags: { utmSource: '555123456' } })).json()).toEqual({ accepted: 2 });
      const v = await app.inject({
        method: 'POST',
        url: '/api/telemetry/visit',
        payload: {
          visitId: randomUUID(),
          flushMsSinceStart: 10,
          events: [
            {
              type: 'visit_started',
              entry: 'game',
              msSinceStart: 0,
              utmSource: '555123456',
              utmMedium: 'social',
              utmCampaign: 'anything',
            },
          ],
        },
      });
      expect(v.statusCode).toBe(202);
      const [visit] = await store.listVisitEvents(new Date().toISOString().slice(0, 10));
      expect(visit).toMatchObject({ utmSource: 'other', utmMedium: 'social' });
      expect(visit).not.toHaveProperty('utmCampaign');
      const url = '/api/games/' + slug + '/landing/stats';
      const report = await app.inject({ url, headers: cookie(owner) });
      expect(report.statusCode).toBe(200);
      expect(report.headers['cache-control']).toContain('no-store');
      expect(report.json().totals).toMatchObject({ views: 2, visits: 2, scroll25: 1, plays: 1 });
      expect(report.body).not.toContain('555123456');
      expect(report.json().campaigns).toContainEqual({ ...tags, views: 1, visits: 1, plays: 1 });
      expect(report.body).not.toContain(owner);
      expect(report.body).not.toContain(payload.viewId);
      expect((await app.inject({ url, headers: cookie('g:other') })).statusCode).toBe(404);
      expect((await app.inject({ url })).statusCode).not.toBe(200);
      expect((await app.inject({ url: url + '?days=90', headers: cookie(owner) })).statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });
});
