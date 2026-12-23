import { describe, expect, it } from 'vitest';
import {
  gameLandingBootstrapScript,
  GAME_LANDING_CSP_HEADER,
  GAME_LANDING_SANDBOX,
  gameLandingPortOffer,
  gameLandingVideoAllowed,
  parseGameLandingMessage,
  withGameLandingBootstrap,
} from './game-landing.js';

describe('game landing contract', () => {
  it('never lets a landing share the site origin', () => {
    expect(GAME_LANDING_SANDBOX).not.toContain('allow-same-origin');
    expect(GAME_LANDING_SANDBOX).not.toContain('allow-top-navigation');
    expect(GAME_LANDING_CSP_HEADER.startsWith(`sandbox ${GAME_LANDING_SANDBOX};`)).toBe(true);
    expect(GAME_LANDING_CSP_HEADER).toContain("connect-src 'none'");
    expect(GAME_LANDING_SANDBOX).toBe('allow-scripts');
    expect(GAME_LANDING_CSP_HEADER).not.toContain('https:');
    expect(GAME_LANDING_CSP_HEADER).not.toContain('frame-src');
  });

  it('opens only store pages over https', () => {
    const source = 'gamedev-landing';
    expect(parseGameLandingMessage({ source, type: 'ready' })).toEqual({ source, type: 'ready' });
    expect(
      parseGameLandingMessage({ source, type: 'open', url: 'https://play.google.com/store/apps/details?id=x' }),
    ).toEqual({ source, type: 'open', url: 'https://play.google.com/store/apps/details?id=x' });
    expect(
      parseGameLandingMessage({
        source,
        type: 'open',
        url: 'https://play.google.com/store/apps/details?id=x',
        measure: true,
      }),
    ).toEqual({ source, type: 'open', url: 'https://play.google.com/store/apps/details?id=x', measure: true });
    expect(
      parseGameLandingMessage({
        source,
        type: 'open',
        url: 'https://play.google.com/store/apps/details?id=x',
        measure: 'yes',
      }),
    ).toEqual({ source, type: 'open', url: 'https://play.google.com/store/apps/details?id=x' });
    for (const url of [
      'http://apps.apple.com/app/id1',
      'https://evil.example/',
      'https://apps.apple.com.evil.example/',
      'https://user@apps.apple.com/',
      'https://apps.apple.com:8443/',
      'javascript:alert(1)',
      42,
    ]) {
      expect(parseGameLandingMessage({ source, type: 'open', url })).toBeNull();
    }
  });

  it('opens only pinned YouTube Shorts of the same game', () => {
    const source = 'gamedev-landing';
    const short = 'https://www.youtube.com/shorts/5UFV-vsfvqE';
    expect(parseGameLandingMessage({ source, type: 'open', url: short })).toEqual({ source, type: 'open', url: short });
    for (const url of [
      'https://www.youtube.com/watch?v=5UFV-vsfvqE',
      'https://www.youtube.com/shorts/5UFV-vsfvqE?list=x',
      'https://www.youtube.com/shorts/5UFV-vsfvqE#t=1',
      'https://www.youtube.com/@gamedev_pl',
      'https://youtube.com/shorts/5UFV-vsfvqE',
      'http://www.youtube.com/shorts/5UFV-vsfvqE',
    ]) {
      expect(parseGameLandingMessage({ source, type: 'open', url })).toBeNull();
    }
    expect(gameLandingVideoAllowed('trenchline-command', short)).toBe(true);
    expect(gameLandingVideoAllowed('trenchline-command', 'https://www.youtube.com/shorts/aaaaaaaaaaa')).toBe(false);
    expect(gameLandingVideoAllowed('neon-grand-prix', short)).toBe(false);
  });

  it('accepts only the known messages', () => {
    const source = 'gamedev-landing';
    expect(parseGameLandingMessage({ source, type: 'play' })).toEqual({ source, type: 'play' });
    expect(parseGameLandingMessage({ source, type: 'menu' })).toEqual({ source, type: 'menu' });
    expect(parseGameLandingMessage({ source, type: 'menu-trigger', visible: 'true' })).toBeNull();
    expect(parseGameLandingMessage({ source, type: 'menu-trigger', visible: false })).toEqual({
      source,
      type: 'menu-trigger',
      visible: false,
    });
    expect(parseGameLandingMessage({ source, type: 'details' })).toBeNull();
    expect(parseGameLandingMessage({ source, type: 'navigate', path: '/privacy' })).toEqual({
      source,
      type: 'navigate',
      path: '/privacy',
    });
    expect(parseGameLandingMessage({ source, type: 'eval' })).toBeNull();
    expect(parseGameLandingMessage({ type: 'play' })).toBeNull();
    expect(parseGameLandingMessage('play')).toBeNull();
  });

  it('accepts a known market but ignores destinations and identities from a landing', () => {
    const message = { source: 'gamedev-landing', type: 'release-alert', store: 'steam' };
    expect(
      parseGameLandingMessage({ ...message, slug: 'other', email: 'a@example.org', url: 'https://example.org' }),
    ).toEqual(message);
    for (const store of [null, 'constructor', '__proto__', 'unknown', ['steam']]) {
      expect(parseGameLandingMessage({ ...message, store })).toBeNull();
    }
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

  it('puts the channel bootstrap ahead of the landing scripts', () => {
    const html = '<!doctype html><html><head><title>x</title><script>go()</script></head></html>';
    const served = withGameLandingBootstrap(html);
    const script = gameLandingBootstrapScript();
    expect(script).toContain("type:'scroll-depth'");
    expect(served.startsWith('<!doctype html><html><head>' + script)).toBe(true);
    expect(withGameLandingBootstrap('<!doctype html><p>x')).toBe('<!doctype html>' + script + '<p>x');
  });

  it('accepts a port offer only with the expected nonce', () => {
    const { port1, port2 } = new MessageChannel();
    const offer = { source: 'gamedev-landing', type: 'port', nonce: 'n'.repeat(24) };
    expect(gameLandingPortOffer(offer, [port2], 'n'.repeat(24))).toBe(port2);
    expect(gameLandingPortOffer(offer, [port2], 'm'.repeat(24))).toBeNull();
    expect(gameLandingPortOffer(offer, [], 'n'.repeat(24))).toBeNull();
    expect(gameLandingPortOffer({ ...offer, type: 'ready' }, [port2], 'n'.repeat(24))).toBeNull();
    port1.close();
    port2.close();
  });
});
