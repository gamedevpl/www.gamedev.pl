import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { landingTickets } from './landing-ticket.js';
import { buildApp } from '../platform/app.js';
import { mintSessionToken, SESSION_COOKIE_NAME } from '../platform/auth.js';
import { FirestoreStore, InMemoryStore } from '../platform/store.js';
import { fakeFirestore } from '../store/fake-firestore.js';

const slug = 'test-game';
const date = '2026-03-01T10:00:00.000Z';
const tags = { utmSource: 'x', utmMedium: 'social', utmCampaign: 'spring' };
const sessionSecret = 'dev-session-secret-change-me';
function opening(day: string) {
  const issued = Date.parse(day + 'T09:00:00Z');
  return { id: randomUUID(), issued, at: issued };
}
const cookie = (uid: string) => ({ cookie: SESSION_COOKIE_NAME + '=' + mintSessionToken(uid, sessionSecret) });

for (const mode of ['firestore', 'memory']) {
  describe(mode + ' landing counters', () => {
    it('deduplicates across API instances without storing a ticket or the submitted text', async () => {
      const firestore = fakeFirestore();
      const first = mode === 'memory' ? new InMemoryStore() : new FirestoreStore(firestore.db);
      const second = mode === 'memory' ? first : new FirestoreStore(firestore.db);
      const view = opening('2026-03-01');
      const attempt = { utmSource: 'unknown-label' };
      const a = first.landingStats,
        b = second.landingStats;
      await a.configure(slug, 'add', tags);
      expect(await a.record(slug, view, tags, ['plays'])).toBe(0);
      expect(await a.record(slug, view, tags, ['views'])).toBe(1);
      expect(await b.record(slug, view, tags, ['views', 'visits'])).toBe(0);
      expect(await b.record(slug, view, attempt, ['plays'])).toBe(0);
      expect(await b.record(slug, view, tags, ['plays', 'plays', 'scroll25'])).toBe(2);
      expect(await a.record(slug, view, tags, ['plays', 'scroll25'])).toBe(0);
      const report = await b.report(slug, 1, view.at);
      expect(report.totals).toMatchObject({ views: 1, visits: 0, plays: 1, scroll25: 1 });
      expect(report).not.toHaveProperty('recent');
      if (mode === 'firestore') {
        const data = (
          await firestore.db
            .collection('landingDaily')
            .doc(slug + '.2026-03-01')
            .get()
        ).data();
        expect(JSON.stringify(data)).not.toContain(view.id);
        expect(JSON.stringify(data)).not.toContain('unknown-label');
      }
    });
    it('sums only requested UTC days and separates titles, tags and tabs', async () => {
      const store = mode === 'memory' ? new InMemoryStore() : new FirestoreStore(fakeFirestore().db);
      const stats = store.landingStats;
      await stats.configure(slug, 'add', tags);
      await stats.configure(slug, 'add', { utmSource: 'x' });
      await stats.record(slug, opening('2026-02-22'), {}, ['views']);
      await stats.record(slug, opening('2026-02-23'), tags, ['views', 'visits', 'scroll25']);
      await stats.record(slug, opening('2026-03-01'), tags, ['views', 'plays']);
      await stats.record(slug, opening('2026-03-01'), { utmSource: 'x' }, ['views', 'visits']);
      await stats.record('other-game', opening('2026-03-01'), tags, ['views', 'plays']);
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
      await stats.record(slug, opening('2026-03-01'), {}, ['views']);
      await stats.record(slug, opening('2026-03-01'), { ...tags, utmCampaign: 'unapproved' }, ['views']);
      await stats.record(slug, opening('2026-03-01'), { utmSource: tags.utmSource }, ['views']);
      await stats.record(slug, opening('2026-03-01'), tags, ['views', 'plays']);
      await stats.record('other-game', opening('2026-03-01'), tags, ['views']);
      expect(JSON.stringify(await stats.report('other-game', 1, Date.parse(date)))).not.toContain('spring');
      expect(await stats.configure(slug, 'remove', tags)).toEqual([]);
      await stats.record(slug, opening('2026-03-01'), tags, ['views']);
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
        await stats.record(slug, opening('2026-03-01'), { utmSource: 'x', utmCampaign: 'post' + i }, [
          'views',
          'plays',
        ]);
      await stats.record(slug, opening('2026-03-01'), {}, ['views', 'visits']);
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
  it('rotates the aggregate filter and keeps the original UTC day for a late action', async () => {
    const mock = fakeFirestore();
    const stats = new FirestoreStore(mock.db).landingStats;
    const issued = Date.parse('2026-03-01T23:59:30Z');
    for (let i = 12; i >= 0; i--) {
      const t = issued - i * 300000;
      await stats.record(slug, { id: 'visit' + i, issued: t, at: t }, {}, ['views']);
    }
    const before = (
      await mock.db
        .collection('landingDaily')
        .doc(slug + '.2026-03-01')
        .get()
    ).data();
    expect(Object.keys(before?.recent)).toHaveLength(7);
    const late = { id: 'visit0', issued, at: issued + 60000 };
    expect(await stats.record(slug, late, {}, ['plays'])).toBe(1);
    expect(await stats.record(slug, late, {}, ['plays'])).toBe(0);
    expect((await stats.report(slug, 1, issued)).totals.plays).toBe(1);
    expect((await stats.report(slug, 1, late.at)).totals.plays).toBe(0);
  });
  it('accepts public views through beta, drops invalid, reviewer and bot traffic and restricts reads', async () => {
    const store = new InMemoryStore();
    const owner = 'g:owner';
    await store.upsertUser({ uid: owner });
    await store.upsertUser({ uid: 'g:other' });
    await store.upsertUser({ uid: 'g:reviewer' });
    await store.ensureGameAccess(slug, owner, date, date);
    await store.setLandingPage(slug, true, 'g:operator');
    vi.stubEnv(
      'X_CONVERSIONS',
      JSON.stringify({
        ...{ consumerKey: 'k', consumerSecret: 's', accessToken: 't', accessSecret: 'a' },
        pixelId: 'p1',
        events: { [slug]: 'tw-p1-e1' },
      }),
    );
    const realFetch = globalThis.fetch;
    const xBodies: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (!String(input).startsWith('https://ads-api.x.com/')) return realFetch(input, init);
      xBodies.push(String(init?.body));
      return new Response('{}');
    });
    const app = await buildApp({
      store,
      sessionSecret,
      betaAllowedUids: [owner, 'g:other', 'g:reviewer'].join(','),
      reviewerUids: 'g:reviewer',
      publicPlaySlugs: slug,
      gamePageRoutes: {
        getRepoPublishedCatalogEntry: async () => ({
          slug,
          title: 'Test',
          genre: 'arcade',
          controls: 'arrows',
          status: 'published',
          submittedBy: null,
          media: null,
          multiplayer: null,
          world: null,
          editor: null,
          sensing: null,
          saves: null,
          orientation: 'any',
        }),
        readPublishedLanding: async (s) => (s === slug ? '<!doctype html><html><body>ok</body></html>' : null),
      },
    });
    try {
      const tickets = landingTickets(sessionSecret, Date.now);
      const pageUrl = '/api/games/' + slug + '/page';
      const page = await app.inject({ url: pageUrl });
      expect(page.statusCode).toBe(200);
      expect(page.headers['cache-control']).toContain('no-store');
      const ticket = page.json().landingTicket;
      expect(tickets.verify(slug, ticket)).not.toBeNull();
      expect((await app.inject({ url: pageUrl })).json().landingTicket).not.toBe(ticket);
      const payload = { slug, ticket, tags, signals: ['views', 'visits'] };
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
      expect((await post({ ticket: 'invalid' })).json()).toEqual({ accepted: 0 });
      expect((await post({ ticket: landingTickets('other-key', Date.now).issue(slug) })).json()).toEqual({
        accepted: 0,
      });
      expect((await post({ ticket: tickets.issue('test-other') })).json()).toEqual({ accepted: 0 });
      expect(
        (await post({ ticket: landingTickets(sessionSecret, () => Date.now() - 31 * 60000).issue(slug) })).json(),
      ).toEqual({ accepted: 0 });
      expect((await post({ signals: ['plays'] })).json()).toEqual({ accepted: 0 });
      expect((await post()).json()).toEqual({ accepted: 2 });
      expect((await post({ signals: ['plays'], tags: { utmSource: 'other' } })).json()).toEqual({ accepted: 0 });
      expect((await post()).json()).toEqual({ accepted: 0 });
      expect((await post({ signals: ['scroll25', 'scroll25', 'plays'] })).json()).toEqual({ accepted: 2 });
      expect((await post({ signals: ['stores'], twclid: 'bad id' })).statusCode).toBe(400);
      await post({ signals: ['plays'], twclid: 'click_1' });
      await post({ signals: ['stores'], twclid: 'click_1', ticket: tickets.issue(slug) });
      await post({ signals: ['stores'], twclid: 'click_1', tags: { utmSource: 'other' } });
      expect(xBodies).toHaveLength(0);
      await post({ signals: ['stores'], twclid: 'click_1' });
      expect(xBodies).toHaveLength(1);
      expect(JSON.parse(xBodies[0]!).conversions[0]).toMatchObject({
        event_id: 'tw-p1-e1',
        identifiers: [{ twclid: 'click_1' }],
      });
      expect((await post({ ticket: tickets.issue(slug), tags: { utmSource: '555123456' } })).json()).toEqual({
        accepted: 2,
      });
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
      expect(report.body).not.toContain(payload.ticket);
      expect((await app.inject({ url, headers: cookie('g:other') })).statusCode).toBe(404);
      expect((await app.inject({ url })).statusCode).not.toBe(200);
      expect((await app.inject({ url: url + '?days=90', headers: cookie(owner) })).statusCode).toBe(400);
      for (let i = 0; i < 15; i++) await post();
      expect((await post({ ticket: tickets.issue(slug) })).statusCode).toBe(429);
    } finally {
      await app.close();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    }
  });
});
