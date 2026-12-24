import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GamesStore } from '../delivery/games-store.js';
import type { SourceDeliveryService } from '../delivery/source-delivery.js';
import { InMemoryStore } from '../platform/store.js';
import { registerCreatorCodeRoutes } from './creator-code.js';

const slug = 'sky-dodge';
const url = `/api/me/studio/games/${slug}/sources/deliver`;
const apps: ReturnType<typeof Fastify>[] = [];

// render.ts calls fx.ts: each version is only consistent with itself.
const versions: Record<string, Record<string, string | null>> = {
  published: { 'game.ts': 'game', 'render.ts': 'render old', 'fx.ts': 'fx old' },
  preview: { 'game.ts': 'game', 'render.ts': 'render new', 'fx.ts': 'fx new' },
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

// The preview belongs to a dropped round; no pointer leads there.
async function setup(stored = versions, listed: object[] = [{ version: 'preview' }, { version: 'published' }]) {
  const staged = [{ path: 'game.ts', content: 'game edited' }];
  const store = new InMemoryStore();
  await store.createSubmission(10, 'g:creator', 'Sky Dodge');
  await store.setSubmissionSlug(10, slug);
  await store.setSubmissionDeliveredVersion(10, 'published');
  await store.createSubmission(11, 'g:creator', 'Sky Dodge');
  await store.setSubmissionSlug(11, slug);
  await store.setSubmissionPreviewVersion(11, 'preview');
  await store.setSubmissionAbandoned(11, new Date().toISOString());
  const gamesStore = {
    listVersions: vi.fn(async () => listed),
    getManifest: vi.fn(async (_slug: string, version: string) =>
      stored[version] ? { sourceFiles: Object.keys(stored[version]), authorship: 'owner' } : null,
    ),
    getSourceFile: vi.fn(async (_slug: string, version: string, path: string) => stored[version]?.[path] ?? null),
    getStagedSourceFiles: vi.fn(async () => staged),
    listStagedSources: vi.fn(async () => ({
      files: staged.map(({ path }) => ({ path, bytes: 1, stagedBy: 'owner' })),
    })),
    clearStagedSources: vi.fn(async () => ({ cleared: staged.length })),
  } as unknown as GamesStore;
  const deliver = vi.fn<SourceDeliveryService['deliver']>(async (input) => ({
    accepted: true,
    slug,
    version: 'new',
    mode: input.mode,
    gateStarted: true,
  }));
  const app = Fastify();
  apps.push(app);
  app.addHook('preHandler', async (request) => {
    request.user = { uid: 'g:creator' } as typeof request.user;
  });
  await registerCreatorCodeRoutes(app, { store, gamesStore, sourceDelivery: { deliver } });
  const send = (payload: object) =>
    app.inject({ method: 'POST', url, payload: { mode: 'publish', attestation: true, ...payload } });
  const delivered = () =>
    Object.fromEntries((deliver.mock.calls[0]?.[0].files ?? []).map((file) => [file.path, file.content]));
  return { deliver, send, delivered };
}

describe('delivery onto the base the client compared against', () => {
  it('merges staged files onto baseVersion when the round pointer is older', async () => {
    const { send, delivered } = await setup();
    expect((await send({ baseVersion: 'preview' })).statusCode).toBe(200);
    expect(delivered()).toEqual({ 'game.ts': 'game edited', 'render.ts': 'render new', 'fx.ts': 'fx new' });
  });

  it('refuses a baseVersion that is no longer the newest build', async () => {
    const { send, deliver } = await setup();
    const response = await send({ baseVersion: 'published' });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'base_changed' });
    expect(deliver).not.toHaveBeenCalled();
  });

  it('never accepts a proposal from another creator as the base', async () => {
    const foreign = { version: 'foreign', deliveryMode: 'proposal', proposal: { id: 'p1', proposerUid: 'g:other' } };
    const { send, deliver, delivered } = await setup({ ...versions, foreign: { 'game.ts': 'foreign' } }, [
      foreign,
      { version: 'preview' },
      { version: 'published' },
    ]);
    expect((await send({ baseVersion: 'foreign' })).statusCode).toBe(409);
    expect(deliver).not.toHaveBeenCalled();
    expect((await send({ baseVersion: 'preview' })).statusCode).toBe(200);
    expect(delivered()).toMatchObject({ 'render.ts': 'render new' });
  });

  it('refuses rather than dropping a file it cannot read from baseVersion', async () => {
    const { send, deliver } = await setup({ ...versions, preview: { ...versions.preview, 'fx.ts': null } });
    expect((await send({ baseVersion: 'preview' })).statusCode).toBe(502);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('keeps the round pointer as the base for clients that send none', async () => {
    const { send, delivered } = await setup();
    expect((await send({})).statusCode).toBe(200);
    expect(delivered()).toEqual({ 'game.ts': 'game edited', 'render.ts': 'render old', 'fx.ts': 'fx old' });
  });
});
