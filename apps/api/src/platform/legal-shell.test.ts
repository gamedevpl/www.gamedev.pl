import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLegalShell, injectLegalFragment, legalShellLocale } from './legal-shell.js';
import { registerSpaShellFallback } from './spa-shell-fallback.js';

const SHELL =
  '<!doctype html><html><head><title>gamedev.pl</title></head><body><div id="root"><div id="boot"></div></div></body></html>';

describe('legalShellLocale', () => {
  it('follows the first language, English or else Polish', () => {
    expect(legalShellLocale('en-US,en;q=0.9,pl;q=0.8')).toBe('en');
    expect(legalShellLocale('pl-PL,pl;q=0.9,en;q=0.8')).toBe('pl');
    expect(legalShellLocale('de-DE,de;q=0.9')).toBe('pl');
  });

  it('gives a reader with no header the English text', () => {
    expect(legalShellLocale(undefined)).toBe('en');
    expect(legalShellLocale('')).toBe('en');
  });
});

describe('injectLegalFragment', () => {
  it('places the fragment last inside #root, after the boot screen', () => {
    const html = injectLegalFragment(SHELL, '<article id="legal-static">x</article>');
    expect(html).toContain('<div id="root"><div id="boot"></div><article id="legal-static">x</article></div></body>');
  });

  it('declines a shell whose #root never closes', () => {
    expect(injectLegalFragment('<div id="root"><div>', '<article></article>')).toBeNull();
  });

  it('declines a shell with no #root', () => {
    expect(injectLegalFragment('<html></html>', '<article></article>')).toBeNull();
  });
});

describe('createLegalShell', () => {
  it('answers only the two legal paths', async () => {
    const shell = createLegalShell({
      readIndexHtml: async () => SHELL,
      readLegalFragment: async () => '<article></article>',
    });
    expect(await shell({ url: '/', headers: {} })).toBeNull();
    expect(await shell({ url: '/privacy/', headers: {} })).toContain('<article>');
    expect(await shell({ url: '/terms?x=1', headers: {} })).toContain('<article>');
  });

  it('retries a fragment that failed to read', async () => {
    let calls = 0;
    const shell = createLegalShell({
      readIndexHtml: async () => SHELL,
      readLegalFragment: async () => (++calls === 1 ? null : '<article></article>'),
    });
    expect(await shell({ url: '/privacy', headers: {} })).toBeNull();
    expect(await shell({ url: '/privacy', headers: {} })).toContain('<article>');
    await shell({ url: '/privacy', headers: {} });
    expect(calls).toBe(2);
  });
});

describe('registerSpaShellFallback with legal fragments', () => {
  const app = Fastify();

  beforeAll(async () => {
    registerSpaShellFallback(app, {
      readIndexHtml: async () => SHELL,
      readLegalFragment: async (doc, locale) => `<article id="legal-static">${doc} ${locale}</article>`,
      getCatalogEntry: async () => null,
      isShareable: async () => true,
    });
    await app.ready();
  });

  afterAll(() => app.close());

  it('serves the policy text in the shell, by language', async () => {
    const en = await app.inject({ method: 'GET', url: '/privacy' });
    expect(en.statusCode).toBe(200);
    expect(en.headers['content-type']).toContain('text/html');
    expect(en.headers.vary).toContain('Accept-Language');
    expect(en.body).toContain('<article id="legal-static">privacy en</article>');

    const pl = await app.inject({ method: 'GET', url: '/terms', headers: { 'accept-language': 'pl-PL,pl;q=0.9' } });
    expect(pl.body).toContain('<article id="legal-static">terms pl</article>');
  });
});
