import { describe, it, expect } from 'vitest';
import { storeProductUrl, type ReleaseStore } from './store-releases.js';

describe('store product URLs', () => {
  it.each([
    ['steam', 'https://store.steampowered.com/app/1234/Name/'],
    ['googlePlay', 'https://play.google.com/store/apps/details?id=com.example.game'],
    ['appStore', 'https://apps.apple.com/pl/app/cozycraft/id12345678'],
    ['tiktok', 'https://www.tiktok.com/minis/mgabc123'],
    ['epic', 'https://store.epicgames.com/en-US/p/cozycraft'],
  ] as const)('pins the host and product path for %s', (store: ReleaseStore, url: string) => {
    expect(storeProductUrl(store, url)).toBe(url);
    for (const other of [
      url.replace('https', 'http'),
      url.replace('https://', 'https://me@'),
      url.replace('.com/', '.com.example/'),
      url + '?next=evil',
      new URL(url).origin + '/redirect',
      'https://example.com/',
    ])
      expect(storeProductUrl(store, other)).toBeNull();
  });
});
