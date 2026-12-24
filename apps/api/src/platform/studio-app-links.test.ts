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

  async function fallbackScript(): Promise<string> {
    const app = await buildOAuthApp(new InMemoryStore());
    const res = await app.inject({ method: 'GET', url: STUDIO_APP_CALLBACK_PATH });
    await app.close();
    const start = res.body.indexOf('<script>') + '<script>'.length;
    return res.body.slice(start, res.body.indexOf('</script>', start));
  }

  async function runFallback(hash: string, options: { search?: string; language?: string } = {}) {
    const elements: Record<string, { href: string; hidden: boolean }> = {};
    const location = {
      search: options.search ?? '',
      hash,
      host: 'www.gamedev.pl',
      pathname: STUDIO_APP_CALLBACK_PATH,
      href: '',
    };
    runInNewContext(await fallbackScript(), {
      URLSearchParams,
      location,
      history: { replaceState: () => undefined },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)', language: options.language ?? 'en-US' },
      document: { getElementById: (id: string) => (elements[id] ??= { href: '', hidden: true }) },
    });
    return { href: location.href, elements };
  }

  const intent = (query: string) =>
    `intent://www.gamedev.pl${STUDIO_APP_CALLBACK_PATH}?${query}#Intent;scheme=https;package=pl.gamedev.studio;end`;

  it('forwards a step-up result carried in the fragment to the Android app', async () => {
    const { href } = await runFallback('#step_up=grant123&action=game.delete&resource=sky');
    expect(href).toBe(intent('step_up=grant123&action=game.delete&resource=sky'));
  });

  it('forwards a step-up fragment whatever the parameter order', async () => {
    const { href } = await runFallback('#resource=sky&action=game.delete&step_up=grant123&extra=1');
    expect(href).toBe(intent('step_up=grant123&action=game.delete&resource=sky'));
  });

  it('words a step-up return as finishing the confirmation, in Polish when asked', async () => {
    const pl = (await runFallback('#step_up=g&action=game.delete&resource=sky', { language: 'pl-PL' })).elements;
    expect(pl['msg-sign-in']?.hidden).toBe(true);
    expect(pl['msg-step-up-pl']?.hidden).toBe(false);
    const en = (await runFallback('', { search: '?step_up=g&action=game.delete&resource=sky' })).elements;
    expect(en['msg-step-up-en']?.hidden).toBe(false);
  });

  it('keeps the sign-in wording for an OAuth return', async () => {
    const { href, elements } = await runFallback('', { search: '?code=c&state=s' });
    expect(elements['msg-sign-in']).toBeUndefined();
    expect(href).toBe(intent('code=c&state=s'));
  });

  it('renders both confirmation messages hidden, Polish included', async () => {
    const app = await buildOAuthApp(new InMemoryStore());
    const res = await app.inject({ method: 'GET', url: STUDIO_APP_CALLBACK_PATH });
    expect(res.body).toContain(
      '<p id="msg-step-up-pl" lang="pl" hidden>Wróć do appki, żeby dokończyć potwierdzenie.</p>',
    );
    await app.close();
  });
});
