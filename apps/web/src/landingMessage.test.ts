import { beforeEach, describe, expect, it, vi } from 'vitest';

let landingLang: typeof import('./landingMessage.js').landingLang;

describe('landingLang', () => {
  beforeEach(async () => {
    vi.resetModules();
    ({ landingLang } = await import('./landingMessage.js'));
  });

  it('follows the site language by default', () => {
    expect(landingLang('pl-PL', '')).toBe('pl');
    expect(landingLang('pl', '?utm_source=x')).toBe('pl');
  });

  it('maps other site languages to English', () => {
    expect(landingLang('ja', '')).toBe('en');
  });

  it('takes a language from the page link', () => {
    expect(landingLang('en', '?lang=ja&utm_source=x')).toBe('ja');
    expect(landingLang('en', '?lang=KO')).toBe('ko');
    expect(landingLang('en', '?lang=pt-br')).toBe('pt-br');
  });

  it('ignores junk in the link', () => {
    expect(landingLang('pl', '?lang=../x')).toBe('pl');
    expect(landingLang('pl', '?lang=japanese')).toBe('pl');
  });

  it('lets a switch of the site language win over the link', () => {
    expect(landingLang('en', '?lang=ja')).toBe('ja');
    expect(landingLang('pl', '?lang=ja')).toBe('pl');
  });
});
