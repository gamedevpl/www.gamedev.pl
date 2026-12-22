import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import type { GitHubClient } from './github-client.js';
import { registerGamePlayRoute } from './game-play-route.js';
import { createOwnShellApproval, declaresOwnShell } from './own-shell.js';

describe('own shell declaration', () => {
  it('reads only the exact GAME.json value', () => {
    expect(declaresOwnShell('{"shell":"own"}')).toBe(true);
    expect(declaresOwnShell('{"shell":true}')).toBe(false);
    expect(declaresOwnShell('{}')).toBe(false);
    expect(declaresOwnShell('null')).toBe(false);
    expect(declaresOwnShell('not json')).toBe(false);
    expect(declaresOwnShell(null)).toBe(false);
  });
});

describe('own shell approval', () => {
  it('follows the allowlist within a minute and fails closed', async () => {
    let time = 0;
    const store = new InMemoryStore();
    const approved = createOwnShellApproval({ store, now: () => time });
    expect(await approved('neon')).toBe(false);
    await store.ownShellGames.update({ allow: ['neon'] }, 'g:op');
    expect(await approved('neon')).toBe(false);
    time += 60_000;
    expect(await approved('neon')).toBe(true);
    expect(await approved('other')).toBe(false);
    vi.spyOn(store.ownShellGames, 'get').mockRejectedValueOnce(new Error('down'));
    time += 60_000;
    expect(await approved('neon')).toBe(false);
    time += 5_000;
    expect(await approved('neon')).toBe(true);
  });

  it('keeps its own list, apart from landings', async () => {
    const store = new InMemoryStore();
    await store.updateLandingPages({ allow: ['neon'] }, 'g:op');
    expect(await store.ownShellGames.get()).toBeNull();
    await store.ownShellGames.update({ allow: ['other'] }, 'g:op');
    expect(Object.keys((await store.getLandingPagesConfig())!.pages)).toEqual(['neon']);
    await expect(store.ownShellGames.update({ remove: ['other'], expectedRevision: 0 }, 'g:op')).rejects.toThrow();
  });
});

it('tells the player only about approved declarations, even from cache', async () => {
  let time = 1;
  const store = new InMemoryStore();
  await store.ownShellGames.update({ allow: ['neon', 'silent'] }, 'g:op');
  const app = Fastify({ logger: false });
  await registerGamePlayRoute(app, {
    store,
    githubClient: {} as GitHubClient,
    now: () => time,
    catalog: {
      storePublishedGame: async (slug: string) => ({
        slug,
        title: slug,
        html: '<html></html>',
        ...(slug === 'silent' ? {} : { ownShell: true as const }),
      }),
      isSlugPublished: async () => true,
      readSnapshotGame: async () => null,
    },
    draftPreview: { canPlayDraft: async () => null, replyWithDraft: async (_, reply) => reply },
  });
  const ownShell = async (slug: string) =>
    (await app.inject({ method: 'GET', url: `/api/games/${slug}` })).json().ownShell;
  expect(await ownShell('neon')).toBe(true);
  expect(await ownShell('silent')).toBeUndefined();
  expect(await ownShell('stranger')).toBeUndefined();
  await store.ownShellGames.update({ remove: ['neon'] }, 'g:op');
  time += 60_000;
  expect(await ownShell('neon')).toBeUndefined();
  await app.close();
});
