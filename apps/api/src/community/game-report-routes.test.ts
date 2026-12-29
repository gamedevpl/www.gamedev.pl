import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { mintToken } from '../platform/submission-token.js';
import { registerGameReportRoutes } from './game-report-routes.js';
import { takeDownSlug } from './moderation-flags.js';

const secret = 'submission-secret';
const JOB = 42;

describe('POST /api/submissions/:token/report', () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    while (apps.length) await apps.pop()!.close();
  });

  async function setup(slug: string | null = 'sky-dodge') {
    const store = new InMemoryStore();
    await store.createSubmission(JOB, 'g:alice', 'Sky Dodge');
    if (slug) await store.setSubmissionSlug(JOB, slug);
    const notify = vi.fn(async () => {});
    const app = Fastify();
    app.decorateRequest('user', null);
    app.addHook('onRequest', async (request) => {
      const uid = request.headers['x-uid'];
      if (typeof uid === 'string') {
        request.user = { uid, tier: request.headers['x-tier'] ?? 'standard' } as unknown as typeof request.user;
      }
    });
    registerGameReportRoutes(app, {
      store,
      now: () => Date.parse('2026-12-29T00:00:00.000Z'),
      submissionTokenSecret: secret,
      notifyFlagRaised: notify,
    });
    apps.push(app);
    const send = (payload: object, headers: Record<string, string> = { 'x-uid': 'g:alice' }, token?: string) =>
      app.inject({
        method: 'POST',
        url: `/api/submissions/${token ?? mintToken(JOB, secret)}/report`,
        headers,
        payload,
      });
    return { store, notify, send };
  }

  it('queues the creator report with the AI reply and tells operators', async () => {
    const { store, notify, send } = await setup();
    const res = await send({ reason: 'hate', note: 'not ok', reply: 'the AI said this' });
    expect(res.statusCode).toBe(200);
    const [flag] = await store.listModerationFlags({ status: 'open' });
    expect(flag).toMatchObject({ slug: 'sky-dodge', source: 'player', reason: 'hate', raisedByUid: 'g:alice' });
    expect(flag!.note).toBe('[draft, job 42]\nnot ok\nAI reply: the AI said this');
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('takes a reply without a note, but not an empty report', async () => {
    const { send } = await setup();
    expect((await send({ reason: 'other', reply: 'bad reply' })).statusCode).toBe(200);
    expect((await send({ reason: 'other', note: '  ' })).statusCode).toBe(400);
    expect((await send({ reason: 'nope', note: 'x' })).statusCode).toBe(400);
  });

  it('accepts a draft that has no address yet', async () => {
    const { store, send } = await setup(null);
    expect((await send({ reason: 'other', note: 'odd question' })).statusCode).toBe(200);
    expect(await store.listModerationFlags()).toMatchObject([{ slug: 'draft:42' }]);
  });

  it.each([null, 'sky-dodge'])('lets a takedown reach the reported draft, named %s since', async (named) => {
    const { store, send } = await setup(null);
    await send({ reason: 'hate', note: 'x' });
    if (named) await store.setSubmissionSlug(JOB, named);
    const [flag] = await store.listModerationFlags();
    const invalidate = vi.fn();
    const at = '2026-12-29T01:00:00.000Z';
    const outcome = await takeDownSlug({
      store,
      slug: flag!.slug,
      reason: 'moderation: hate',
      at,
      invalidatePublishedGameCaches: invalidate,
    });
    expect(outcome.blocked).toBe(true);
    expect((await store.getSubmission(JOB))?.moderationBlockedAt).toBe(at);
    expect(invalidate).toHaveBeenCalledWith(named ?? 'draft:42');
  });

  it('refuses strangers, signed-out, blocked and forged tokens', async () => {
    const { store, send } = await setup();
    const body = { reason: 'other', note: 'x' };
    expect((await send(body, { 'x-uid': 'g:mallory' })).statusCode).toBe(404);
    expect((await send(body, {})).statusCode).toBe(401);
    expect((await send(body, { 'x-uid': 'g:alice', 'x-tier': 'blocked' })).statusCode).toBe(403);
    expect((await send(body, { 'x-uid': 'g:alice' }, 'forged')).statusCode).toBe(400);
    expect(await store.listModerationFlags()).toEqual([]);
  });
});
