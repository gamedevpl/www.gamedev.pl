import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { InvalidUploadError } from '../platform/upload-error.js';
import { assertLandingDeliverable } from './landing-delivery.js';
import { toRecentBuild } from './recent-builds.js';

const GOOD = '<!doctype html><html><body>Neon Courier</body></html>';

describe('LANDING.html deliveries', () => {
  it('requires an allowed landing and actual PNGs of the declared dimensions', async () => {
    const store = new InMemoryStore();
    const card = { path: 'OG.png', content: PNG.sync.write(new PNG({ width: 1200, height: 600 })).toString('base64') };
    const icon = {
      path: 'FAVICON.png',
      content: PNG.sync.write(new PNG({ width: 64, height: 64 })).toString('base64'),
    };
    const landing = { path: 'LANDING.html', content: GOOD };
    const send = (...files: (typeof landing)[]) => assertLandingDeliverable(store, 'neon-courier', files);
    await expect(send(landing, card)).rejects.toThrow(/allowlist/);
    await store.setLandingPage('neon-courier', true, 'g:operator');
    await expect(send(icon)).rejects.toThrow(/require LANDING/);
    await expect(send(landing, card, icon)).resolves.toBeUndefined();
    await expect(send(landing, { ...card, content: icon.content })).rejects.toThrow(/1200×600/);
    await expect(send(landing, { ...icon, content: icon.content.slice(0, 40) })).rejects.toThrow(/64×64/);
    await expect(send(landing, { ...icon, content: '<svg/>' })).rejects.toThrow(/64×64/);
  });

  it('refuses a landing from a game the ops allowlist does not name', async () => {
    const store = new InMemoryStore();
    const files = [{ path: 'SPEC.md' }, { path: 'LANDING.html', content: GOOD }];
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).rejects.toBeInstanceOf(InvalidUploadError);
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).rejects.toThrow(/allowlist/);

    await store.setLandingPage('neon-courier', true, 'g:operator');
    await expect(assertLandingDeliverable(store, 'neon-courier', files)).resolves.toBeUndefined();
  });

  it('refuses a landing the site would never show, with a readable reason', async () => {
    const store = new InMemoryStore();
    await store.setLandingPage('neon-courier', true, 'g:operator');
    const deliver = (content: string, encoding?: 'base64') =>
      assertLandingDeliverable(store, 'neon-courier', [{ path: 'LANDING.html', content, encoding }]);

    await expect(deliver('<html><body>hi</body></html>')).rejects.toThrow(/LANDING\.html would never show: .*doctype/i);
    const huge = `<!doctype html><html><body>${'x'.repeat(4 * 1024 * 1024)}</body></html>`;
    await expect(deliver(huge)).rejects.toThrow(/LANDING\.html would never show: .*MiB/);
    await expect(deliver(Buffer.from(GOOD).toString('base64'), 'base64')).resolves.toBeUndefined();
    await expect(deliver(Buffer.from([0xff, 0xfe, 0x00]).toString('base64'), 'base64')).rejects.toThrow(/UTF-8/);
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
