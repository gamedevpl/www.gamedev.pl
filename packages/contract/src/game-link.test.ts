import { describe, expect, it } from 'vitest';
import { gameLink } from './game-link.js';

describe('gameLink', () => {
  it.each([
    ['https://store.steampowered.com/app/123456/Some_Game/', 'Steam', 'https://store.steampowered.com/app/123456/'],
    [
      'https://store.epicgames.com/en-US/p/some-game-1a2b',
      'Epic Games Store',
      'https://store.epicgames.com/en-US/p/some-game-1a2b',
    ],
    ['https://apps.apple.com/pl/app/some-game/id987654321', 'App Store', 'https://apps.apple.com/pl/app/id987654321'],
    [
      'https://play.google.com/store/apps/details?id=pl.gamedev.some_game&hl=pl',
      'Google Play',
      'https://play.google.com/store/apps/details?id=pl.gamedev.some_game',
    ],
  ])('rebuilds %s', (raw, store, url) => {
    expect(gameLink(raw)).toEqual({ store, url });
  });

  it('keeps short campaign tags and drops everything else', () => {
    const page = 'https://store.steampowered.com/app/1/';
    expect(gameLink(`${page}?utm_source=gamedevpl&utm_medium=demo&token=secret#save`)?.url).toBe(
      `${page}?utm_source=gamedevpl&utm_medium=demo`,
    );
    expect(gameLink(`${page}?utm_source=${'a'.repeat(41)}&utm_campaign=a%20b`)?.url).toBe(page);
  });

  it.each([
    'http://store.steampowered.com/app/1/',
    'https://store.steampowered.com.evil.example/app/1/',
    'https://evil.example/app/1/',
    'https://user:pass@store.steampowered.com/app/1/',
    'https://store.steampowered.com:8443/app/1/',
    'https://store.steampowered.com/login/?redir=app/1',
    'https://store.steampowered.com/app/abc/',
    'https://store.epicgames.com/en-US/p/a/../../redirect',
    'https://apps.apple.com/pl/developer/id1',
    'https://play.google.com/store/apps/details?id=a%26b',
    'https://play.google.com/store/apps/dev?id=1',
    'javascript:alert(1)',
    'data:text/html,x',
    '//store.steampowered.com/app/1/',
    'https://constructor/app/1/',
    `https://store.steampowered.com/app/1/${'a'.repeat(512)}`,
    '',
    null,
    { href: 'https://store.steampowered.com/app/1/' },
  ])('refuses %s', (raw) => {
    expect(gameLink(raw)).toBeNull();
  });
});
