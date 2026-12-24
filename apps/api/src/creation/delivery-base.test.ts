import { expect, it, vi } from 'vitest';
import type { GamesStore, VersionManifest } from '../delivery/games-store.js';
import { listOwnVersions } from './delivery-base.js';

const row = (version: string, extra: object = {}) => ({ version, ...extra }) as VersionManifest;
const name = (index: number) => `v${String(index).padStart(3, '0')}`;

function storeOf(rows: VersionManifest[]) {
  const listVersions = vi.fn<GamesStore['listVersions']>(async (_slug, options) =>
    rows.filter((item) => !options?.before || item.version < options.before).slice(0, options?.limit),
  );
  return { listVersions };
}

it('skips pages of foreign proposals to reach the newest own build', async () => {
  const proposals = Array.from({ length: 45 }, (_, index) => row(name(100 - index), { deliveryMode: 'proposal' }));
  const store = storeOf([...proposals, row('v002'), row('v001')]);
  expect(await listOwnVersions(store, 'g', { limit: 1 })).toEqual([row('v002')]);
  expect(await listOwnVersions(store, 'g', { limit: 5 })).toHaveLength(2);
  expect(await listOwnVersions(store, 'g', { limit: 5, before: 'v002' })).toEqual([row('v001')]);
});

it('keeps an adopted proposal, which became the game', async () => {
  const adopted = row('v2', { deliveryMode: 'proposal', adopted: { proposalId: 'p1', byUid: null, at: 'now' } });
  expect(await listOwnVersions(storeOf([adopted, row('v1')]), 'g', { limit: 1 })).toEqual([adopted]);
});

it('returns nothing when only proposals exist', async () => {
  expect(await listOwnVersions(storeOf([row('v1', { deliveryMode: 'proposal' })]), 'g', { limit: 3 })).toEqual([]);
});
