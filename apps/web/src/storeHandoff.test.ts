import { describe, expect, it } from 'vitest';
import { landingVisitMessage, storeHandoffHref } from './storeHandoff.js';

describe('storeHandoffHref', () => {
  const play = 'https://play.google.com/store/apps/details?id=pl.gamedev.games.cozycraft';

  it('passes the landing campaign to Google Play as the install referrer', () => {
    const href = storeHandoffHref(play, '?utm_source=x&utm_medium=cpc&utm_campaign=start_pl&fbclid=1');
    expect(href).toBe(play + '&referrer=utm_source%3Dx%26utm_medium%3Dcpc%26utm_campaign%3Dstart_pl');
    expect(new URL(href).searchParams.get('referrer')).toBe('utm_source=x&utm_medium=cpc&utm_campaign=start_pl');
  });

  it('leaves untagged visits and other stores alone', () => {
    expect(storeHandoffHref(play, '')).toBe(play);
    expect(storeHandoffHref(play, '?ref=abc')).toBe(play);
    const apple = 'https://apps.apple.com/app/id6848534387';
    expect(storeHandoffHref(apple, '?utm_source=x')).toBe(apple);
  });
});

describe('landingVisitMessage', () => {
  it('passes only the campaign tags to a landing', () => {
    expect(landingVisitMessage('?utm_source=x&utm_medium=cpc&utm_campaign=start_pl&twclid=abc')).toEqual({
      type: 'visit',
      utmSource: 'x',
      utmMedium: 'cpc',
      utmCampaign: 'start_pl',
    });
    expect(landingVisitMessage('?twclid=abc')).toBeNull();
  });
});
