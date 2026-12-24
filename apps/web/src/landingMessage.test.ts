import { describe, expect, it } from 'vitest';
import { landingLang } from './landingMessage.js';

describe('landingLang', () => {
  it('follows the site language by default', () => {
    expect(landingLang('pl-PL', '')).toBe('pl');
    expect(landingLang('en', '?utm_source=x')).toBe('en');
    expect(landingLang('ja', '')).toBe('en');
  });

  it('takes a language from the page link', () => {
    expect(landingLang('en', '?lang=ja&utm_source=x')).toBe('ja');
    expect(landingLang('pl', '?lang=KO')).toBe('ko');
    expect(landingLang('en', '?lang=pt-br')).toBe('pt-br');
  });

  it('ignores junk in the link', () => {
    expect(landingLang('pl', '?lang=../x')).toBe('pl');
    expect(landingLang('en', '?lang=japanese')).toBe('en');
  });
});
