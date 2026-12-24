import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { mintToken } from '../platform/submission-token.js';
import { registerGateFrameRoute } from './gate-frame-route.js';

const secret = 'gate-frame-test-secret';
const metadata = JSON.stringify({ captures: { goal: { file: 'goal.png' } } });

async function setup({ uid = 'owner', manifestJobId = 7 } = {}) {
  const store = new InMemoryStore();
  await store.createSubmission(7, 'owner', 'Soccer');
  await store.setSubmissionSlug(7, 'soccer');
  await store.createSubmission(6, 'owner', 'Soccer');
  await store.setSubmissionSlug(6, 'soccer');
  await store.createSubmission(8, 'owner', 'Chess');
  await store.setSubmissionSlug(8, 'chess');
  const app = Fastify();
  app.decorateRequest('user', null);
  app.decorateRequest('clientIp', '');
  app.addHook('onRequest', async (request) => {
    request.user = { uid } as never;
    request.clientIp = '1.2.3.4';
  });
  await registerGateFrameRoute(app, {
    store,
    gamesStore: {
      getManifest: async () => ({ jobId: manifestJobId }) as never,
      getDerivedArtifact: async (_slug, _version, name) => Buffer.from(name.endsWith('.json') ? metadata : 'png'),
    },
    now: Date.now,
    submissionTokenSecret: secret,
    checkUserAccess: () => true,
    mediaByIp: new Map(),
    maxMediaPerWindow: 100,
    mediaRateLimitWindowMs: 60_000,
  });
  return (path: string) => app.inject({ url: `/api/submissions/${mintToken(7, secret)}/gate-frame/${path}` });
}

describe('gate frame route', () => {
  it('serves a captured frame to the owner without shared caching', async () => {
    const response = await (await setup())('v2/goal.png');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('image/png');
    expect(response.headers['cache-control']).toContain('private');
  });

  it('hides the frame from anyone else', async () => {
    expect((await (await setup({ uid: 'stranger' }))('v2/goal.png')).statusCode).toBe(404);
  });

  it('serves a version from an earlier round of the same game', async () => {
    expect((await (await setup({ manifestJobId: 6 }))('v1/goal.png')).statusCode).toBe(200);
    expect((await (await setup({ manifestJobId: 6, uid: 'stranger' }))('v1/goal.png')).statusCode).toBe(404);
  });

  it('refuses a version whose round holds another slug, and files outside the capture list', async () => {
    expect((await (await setup({ manifestJobId: 8 }))('v2/goal.png')).statusCode).toBe(404);
    expect((await (await setup({ manifestJobId: 9 }))('v2/goal.png')).statusCode).toBe(404);
    const get = await setup();
    expect((await get('v2/other.png')).statusCode).toBe(404);
    expect((await get('v2/metadata.json')).statusCode).toBe(404);
  });
});
