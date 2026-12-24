import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { buildOAuthApp } from './oauth-cli-test-app.js';
import { InMemoryStore } from './store.js';
import { STUDIO_APP_CALLBACK_CSP, STUDIO_APP_CALLBACK_PATH, studioAppRedirectUri } from './studio-app-links.js';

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
    expect(res.headers['content-security-policy']).toBe(STUDIO_APP_CALLBACK_CSP);
    await app.close();
  });

  it('offers Android an explicit intent hop to the app, built on the client', async () => {
    const app = await buildOAuthApp(new InMemoryStore());
    const res = await app.inject({ method: 'GET', url: STUDIO_APP_CALLBACK_PATH });
    expect(res.body).toContain('#Intent;scheme=https;package=pl.gamedev.studio;end');
    const start = res.body.indexOf('<script>') + '<script>'.length;
    const script = res.body.slice(start, res.body.indexOf('</script>', start));
    const hash = createHash('sha256').update(script).digest('base64');
    expect(STUDIO_APP_CALLBACK_CSP).toContain(`'sha256-${hash}'`);
    expect(STUDIO_APP_CALLBACK_CSP).toContain("default-src 'none'");
    await app.close();
  });

  it('forwards a step-up result carried in the fragment to the Android app', async () => {
    const app = await buildOAuthApp(new InMemoryStore());
    const res = await app.inject({ method: 'GET', url: STUDIO_APP_CALLBACK_PATH });
    const start = res.body.indexOf('<script>') + '<script>'.length;
    const script = res.body.slice(start, res.body.indexOf('</script>', start));
    const link = { href: '', hidden: true };
    const location = {
      search: '',
      hash: '#step_up=grant123&action=game.delete&resource=sky',
      host: 'www.gamedev.pl',
      pathname: STUDIO_APP_CALLBACK_PATH,
      href: '',
    };
    runInNewContext(script, {
      location,
      history: { replaceState: () => undefined },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)' },
      document: { getElementById: () => link },
    });
    expect(location.href).toBe(
      `intent://www.gamedev.pl${STUDIO_APP_CALLBACK_PATH}?step_up=grant123&action=game.delete&resource=sky` +
        '#Intent;scheme=https;package=pl.gamedev.studio;end',
    );
    await app.close();
  });
});
