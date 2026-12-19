import { describe, expect, it } from 'vitest';
import { GAME_LANDING_CSP_HEADER, GAME_LANDING_SANDBOX, parseGameLandingMessage } from './game-landing.js';

describe('game landing contract', () => {
  it('never lets a landing share the site origin', () => {
    expect(GAME_LANDING_SANDBOX).not.toContain('allow-same-origin');
    expect(GAME_LANDING_SANDBOX).not.toContain('allow-top-navigation');
    expect(GAME_LANDING_CSP_HEADER.startsWith(`sandbox ${GAME_LANDING_SANDBOX};`)).toBe(true);
    expect(GAME_LANDING_CSP_HEADER).toContain("connect-src 'none'");
  });

  it('accepts only the known messages', () => {
    const source = 'gamedev-landing';
    expect(parseGameLandingMessage({ source, type: 'play' })).toEqual({ source, type: 'play' });
    expect(parseGameLandingMessage({ source, type: 'details' })).toEqual({ source, type: 'details' });
    expect(parseGameLandingMessage({ source, type: 'navigate', path: '/privacy' })).toEqual({
      source,
      type: 'navigate',
      path: '/privacy',
    });
    expect(parseGameLandingMessage({ source, type: 'eval' })).toBeNull();
    expect(parseGameLandingMessage({ type: 'play' })).toBeNull();
    expect(parseGameLandingMessage('play')).toBeNull();
  });

  it('keeps navigation on the site', () => {
    const source = 'gamedev-landing';
    for (const path of [
      '//evil.example',
      'https://evil.example',
      'javascript:alert(1)',
      '/\\evil.example',
      'privacy',
    ]) {
      expect(parseGameLandingMessage({ source, type: 'navigate', path })).toBeNull();
    }
  });
});
