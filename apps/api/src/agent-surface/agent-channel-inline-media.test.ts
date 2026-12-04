import Fastify from 'fastify';
import { expect, it } from 'vitest';
import type { GamesStore } from '../delivery/games-store.js';
import { mintAgentToken } from '../platform/agent-token.js';
import { DELIVERY_MAX_INLINE_BODY_BYTES } from '../platform/games-repo-contract.js';
import { InMemoryStore } from '../platform/store.js';
import { registerAgentChannelRoutes } from './agent-channel.js';

it('accepts multiple inline clips together within the delivery budget', async () => {
  const app = Fastify();
  const store = new InMemoryStore();
  const secret = 'local-unit-test';
  const slug = 'dialogue';
  const jobId = 42;
  await store.createSubmission(jobId, 'g:owner', 'Dialogue');
  await store.setSubmissionSlug(jobId, slug);
  const clip = Buffer.alloc(512 * 1024, 255).toString('base64');
  const files = ['audio/first.mp3', 'audio/second.mp3'].map((path) => ({ path, content: clip }));
  const headers = { authorization: `Bearer ${mintAgentToken(jobId, secret, { roundGeneration: 1 })}` };
  try {
    await registerAgentChannelRoutes(app, {
      store,
      agentTokenSecret: secret,
      gamesStore: {} as GamesStore,
      sourceDelivery: {
        deliver: async (input) => {
          expect(input.files).toEqual(files);
          return { accepted: true, slug, mode: 'preview', version: 'v1', gateStarted: false };
        },
      },
    });
    const request = { method: 'POST' as const, url: '/api/agent/build/sources', headers };
    const accepted = await app.inject({ ...request, payload: { slug, mode: 'preview', files } });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ accepted: true });
    const oversized = await app.inject({
      ...request,
      payload: { padding: 'x'.repeat(DELIVERY_MAX_INLINE_BODY_BYTES) },
    });
    expect(oversized.statusCode).toBe(413);
  } finally {
    await app.close();
  }
});
