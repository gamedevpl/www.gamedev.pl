import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { InvalidUploadError } from '../platform/upload-error.js';
import { assertLandingDeliverable } from './landing-delivery.js';
import { toRecentBuild } from './recent-builds.js';

describe('LANDING.html deliveries', () => {
  it('refuses a landing from a game the ops allowlist does not name', async () => {
    const store = new InMemoryStore();
    const files = [{ path: 'SPEC.md' }, { path: 'LANDING.html' }];
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).rejects.toBeInstanceOf(InvalidUploadError);
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).rejects.toThrow(/allowlist/);

    await store.setLandingPage('neon-courier', true, 'g:operator');
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).resolves.toBeUndefined();
  });

  it('lets every game deliver without a landing', async () => {
    await expect(
      assertLandingDeliverable(new InMemoryStore(), 'neon-courier', [{ path: 'SPEC.md' }]),
    ).resolves.toBeUndefined();
  });

  it('marks builds that carry a landing', () => {
    const base = { slug: 'neon-courier', version: 'v1', createdAt: '2026-08-01T00:00:00.000Z', jobId: 7 };
    expect(toRecentBuild({ ...base, sourceFiles: ['SPEC.md', 'LANDING.html'] }).landing).toBe(true);
    expect(toRecentBuild({ ...base, sourceFiles: ['SPEC.md'] }).landing).toBeUndefined();
  });
});
