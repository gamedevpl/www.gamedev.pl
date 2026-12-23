import { describe, expect, it, vi } from 'vitest';
import { oauthHeader, parseXConversionsConfig, xConversions, type XConversionsConfig } from './x-conversions.js';

const config: XConversionsConfig = {
  consumerKey: 'xvz1evFS4wEEPTGEFPHBog',
  consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
  accessToken: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
  accessSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE',
  pixelId: 'oka17',
  events: { cozycraft: 'tw-oka17-oka18' },
};

describe('oauthHeader', () => {
  it('matches the published OAuth 1.0a signing example', () => {
    const header = oauthHeader(
      config,
      'POST',
      'https://api.twitter.com/1.1/statuses/update.json?include_entities=true&status=' +
        encodeURIComponent('Hello Ladies + Gentlemen, a signed OAuth request!'),
      'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg',
      1318622958,
    );
    expect(header).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
  });
});

describe('xConversions', () => {
  it('is off without a valid secret', () => {
    expect(xConversions(parseXConversionsConfig(undefined))).toBeNull();
    expect(xConversions(parseXConversionsConfig('{"pixelId":"a"}'))).toBeNull();
    expect(xConversions(parseXConversionsConfig('not json'))).toBeNull();
  });

  it('sends only the click id for a configured game', async () => {
    const send = vi.fn(async () => new Response('{}', { status: 200 }));
    const ads = xConversions(parseXConversionsConfig(JSON.stringify(config)), send as unknown as typeof fetch)!;
    expect(await ads.storeClick('cozycraft', 'abc_123', 'view-1', Date.UTC(2026, 11, 23))).toBe(true);
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ads-api.x.com/12/measurement/conversions/oka17');
    const body = JSON.parse(String(init.body)) as { conversions: Array<Record<string, unknown>> };
    expect(body.conversions).toHaveLength(1);
    expect(body.conversions[0]).toMatchObject({
      conversion_time: '2026-12-23T00:00:00.000Z',
      event_id: 'tw-oka17-oka18',
      identifiers: [{ twclid: 'abc_123' }],
    });
    expect(Object.keys(body.conversions[0]!).sort()).toEqual([
      'conversion_id',
      'conversion_time',
      'event_id',
      'identifiers',
    ]);
    expect((init.headers as Record<string, string>).authorization).toMatch(/^OAuth oauth_consumer_key=/);
  });

  it('skips other games and malformed ids, and swallows failures', async () => {
    const send = vi.fn(async () => {
      throw new Error('down');
    });
    const onError = vi.fn();
    const ads = xConversions(config, send as unknown as typeof fetch, onError)!;
    expect(await ads.storeClick('other-game', 'abc', 'v', 0)).toBe(false);
    expect(await ads.storeClick('cozycraft', 'a b', 'v', 0)).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(await ads.storeClick('cozycraft', 'abc', 'v', 0)).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
  });
});
