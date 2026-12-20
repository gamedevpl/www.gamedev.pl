import { describe, expect, it } from 'vitest';
import { buildOAuthApp } from './oauth-cli-test-app.js';
import { InMemoryStore } from './store.js';
import { STUDIO_APP_CALLBACK_PATH, studioAppRedirectUri } from './studio-app-links.js';

describe('Studio app OAuth redirect', () => {
  it('is an HTTPS path on the canonical origin', () => {
    expect(studioAppRedirectUri()).toBe(`https://www.gamedev.pl${STUDIO_APP_CALLBACK_PATH}`);
  });

  it('the callback page, reached without the app, keeps the code out of the page and referrers', async () => {
    const app = await buildOAuthApp(new InMemoryStore());
    const res = await app.inject({ method: 'GET', url: `${STUDIO_APP_CALLBACK_PATH}?code=secret-code&state=s` });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('secret-code');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    await app.close();
  });
});
