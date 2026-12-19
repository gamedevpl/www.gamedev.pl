import { describe, expect, it } from 'vitest';
import { InMemoryStore, LandingPagesConflictError } from '../../platform/store.js';
import { normalizeLandingPagesConfig } from './landing-pages.js';

describe('landing allowlist store', () => {
  it('grants nothing from a document without the current version', () => {
    const at = '2026-12-19T00:00:00.000Z';
    expect(normalizeLandingPagesConfig({ pages: { cozycraft: { updatedAt: at, updatedBy: 'g:op' } } })).toEqual({
      version: 2,
      revision: 0,
      pages: {},
      legacySlugs: ['cozycraft'],
    });
    const mixed = normalizeLandingPagesConfig({
      version: 2,
      revision: 4,
      pages: {
        cozycraft: { updatedAt: at, updatedBy: 'g:op' },
        'neon-courier': { sha256: 'a'.repeat(64), updatedAt: at, updatedBy: 'g:op' },
      },
    });
    expect(Object.keys(mixed.pages)).toEqual(['cozycraft']);
    expect(mixed.legacySlugs).toEqual(['neon-courier']);
    expect(mixed.revision).toBe(4);
  });

  it('applies explicit changes and bumps the revision', async () => {
    const store = new InMemoryStore();
    const first = await store.updateLandingPages({ allow: ['cozycraft', 'neon-courier'] }, 'g:op');
    expect(first.revision).toBe(1);
    const second = await store.updateLandingPages({ remove: ['cozycraft'], expectedRevision: 1 }, 'g:op');
    expect(Object.keys(second.pages)).toEqual(['neon-courier']);
    expect(second.revision).toBe(2);
  });

  it('refuses a write made against an old revision', async () => {
    const store = new InMemoryStore();
    await store.updateLandingPages({ allow: ['cozycraft'] }, 'g:op');
    // Another tab or the CLI withdraws the game meanwhile.
    await store.setLandingPage('cozycraft', false, 'g:cli');
    await expect(
      store.updateLandingPages({ allow: ['neon-courier'], expectedRevision: 1 }, 'g:op'),
    ).rejects.toBeInstanceOf(LandingPagesConflictError);
    const config = await store.getLandingPagesConfig();
    expect(config.pages).toEqual({});
    expect(config.revision).toBe(2);
  });

  it('never re-adds a withdrawn game on an explicit add of another one', async () => {
    const store = new InMemoryStore();
    await store.updateLandingPages({ allow: ['cozycraft'] }, 'g:op');
    await store.setLandingPage('cozycraft', false, 'g:cli');
    await store.updateLandingPages({ allow: ['neon-courier'] }, 'g:op');
    expect(Object.keys((await store.getLandingPagesConfig()).pages)).toEqual(['neon-courier']);
  });

  it('rejects a malformed slug', async () => {
    await expect(new InMemoryStore().updateLandingPages({ allow: ['Bad Slug'] }, 'g:op')).rejects.toThrow(/slug/);
  });
});
