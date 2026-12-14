// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { rememberSplashPlay, takeSplashPlay } from './splashPlayResume.js';

describe('splash play resume', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('hands the remembered game back exactly once', () => {
    rememberSplashPlay('bawidev', 1_000);
    expect(takeSplashPlay(2_000)).toBe('bawidev');
    expect(takeSplashPlay(2_000)).toBeNull();
  });

  it('forgets a request that went stale before the visitor signed in', () => {
    rememberSplashPlay('bawidev', 1_000);
    expect(takeSplashPlay(1_000 + 11 * 60 * 1000)).toBeNull();
    expect(takeSplashPlay(2_000)).toBeNull();
  });

  it('ignores slugs and stored values that are not a plain game slug', () => {
    rememberSplashPlay('../admin', 1_000);
    expect(takeSplashPlay(2_000)).toBeNull();
    window.sessionStorage.setItem('gdp:splash-play-resume', JSON.stringify({ slug: 'a/b', at: 1_000 }));
    expect(takeSplashPlay(2_000)).toBeNull();
    window.sessionStorage.setItem('gdp:splash-play-resume', 'not json');
    expect(takeSplashPlay(2_000)).toBeNull();
  });
});
