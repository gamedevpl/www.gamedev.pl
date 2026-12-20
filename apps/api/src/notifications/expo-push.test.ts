import { describe, expect, it } from 'vitest';
import { ExpoPusher, EXPO_PUSH_SEND_URL, expoEndpoint, isExpoPushToken, RoutingPusher } from './expo-push.js';
import { createPusherFromEnv, NoopPusher, type PushPayload } from './pusher.js';

const TOKEN = 'ExponentPushToken[abcdEFGH1234_-xy]';
const payload: PushPayload = { title: 'Gra gotowa', body: 'Zagraj', url: 'https://www.gamedev.pl/studio', tag: 'n1' };
const expoSub = { endpoint: expoEndpoint(TOKEN), keys: { p256dh: '', auth: '' } };
const webSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'k', auth: 'a' } };

function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('Expo push', () => {
  it('recognises Expo push tokens only', () => {
    expect(isExpoPushToken(TOKEN)).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[abcdEFGH1234]')).toBe(true);
    expect(isExpoPushToken('https://fcm.googleapis.com/x')).toBe(false);
    expect(isExpoPushToken('ExponentPushToken[]')).toBe(false);
    expect(isExpoPushToken('ExponentPushToken[a b]')).toBe(false);
  });

  it('posts the message to the Expo API with the tap target in data', async () => {
    const { impl, calls } = fakeFetch({ data: { status: 'ok', id: 't1' } });
    const pusher = new ExpoPusher({ fetchImpl: impl, accessToken: 'expo-secret' });
    expect(await pusher.send(expoSub, payload)).toEqual({ outcome: 'sent' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(EXPO_PUSH_SEND_URL);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer expo-secret');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      to: TOKEN,
      title: 'Gra gotowa',
      body: 'Zagraj',
      sound: 'default',
      data: { url: 'https://www.gamedev.pl/studio', tag: 'n1' },
    });
  });

  it('reports an uninstalled app as gone so the fan-out prunes it', async () => {
    const { impl } = fakeFetch({ data: { status: 'error', details: { error: 'DeviceNotRegistered' } } });
    expect(await new ExpoPusher({ fetchImpl: impl }).send(expoSub, payload)).toEqual({ outcome: 'gone' });
  });

  it('treats other failures as transient', async () => {
    const rateLimited = fakeFetch({}, 429);
    expect(await new ExpoPusher({ fetchImpl: rateLimited.impl }).send(expoSub, payload)).toEqual({
      outcome: 'error',
      status: 429,
    });
    const throwing = (async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    expect(await new ExpoPusher({ fetchImpl: throwing }).send(expoSub, payload)).toEqual({ outcome: 'error' });
  });

  it('routes each endpoint to its transport and never prunes for a missing one', async () => {
    const web = new NoopPusher();
    const webOnly = new RoutingPusher({ web });
    expect(await webOnly.send(expoSub, payload)).toEqual({ outcome: 'error' });
    expect(await webOnly.send(webSub, payload)).toEqual({ outcome: 'sent' });
    expect(web.sent.map((s) => s.subscription.endpoint)).toEqual([webSub.endpoint]);

    const expo = new NoopPusher();
    const expoOnly = new RoutingPusher({ expo });
    expect(await expoOnly.send(webSub, payload)).toEqual({ outcome: 'error' });
    expect(await expoOnly.send(expoSub, payload)).toEqual({ outcome: 'sent' });
  });

  it('turns Expo push on only when asked to', () => {
    expect(createPusherFromEnv({})).toBeUndefined();
    expect(createPusherFromEnv({ EXPO_PUSH_ENABLED: 'true' })?.name).toBe('expo');
    expect(
      createPusherFromEnv({ VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'k', EXPO_PUSH_ENABLED: 'true' })?.name,
    ).toBe('web-push+expo');
  });
});
