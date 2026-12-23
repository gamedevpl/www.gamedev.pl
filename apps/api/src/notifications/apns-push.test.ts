import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  APNS_JWT_TTL_MS,
  ApnsPusher,
  apnsEndpoint,
  createApnsPusherFromEnv,
  parseApnsEndpoint,
  type ApnsRequest,
} from './apns-push.js';
import { createPusherFromEnv } from './pusher.js';
import { RoutingPusher } from './push-routing.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const token = 'ab'.repeat(32);
const sub = { endpoint: apnsEndpoint('production', token), keys: { p256dh: '', auth: '' } };
const payload = {
  title: 'Draft ready',
  body: '“Sky” is playable.',
  url: 'https://www.gamedev.pl/status/t',
  tag: 'sub-1-x',
};

function pusher(status: number, body = '', now = () => 1_000_000) {
  const requests: ApnsRequest[] = [];
  const transport = vi.fn(async (request: ApnsRequest) => {
    requests.push(request);
    return { status, body };
  });
  return { requests, pusher: new ApnsPusher({ keyId: 'KEY123', teamId: 'TEAM456', privateKey: pem, transport, now }) };
}

describe('ApnsPusher', () => {
  it('sends an alert to the device with a verifiable ES256 provider token', async () => {
    const { pusher: apns, requests } = pusher(200);
    expect(await apns.send(sub, payload)).toEqual({ outcome: 'sent' });
    const [request] = requests;
    expect(request.origin).toBe('https://api.push.apple.com');
    expect(request.path).toBe(`/3/device/${token}`);
    expect(request.headers['apns-topic']).toBe('pl.gamedev.studio');
    expect(request.headers['apns-push-type']).toBe('alert');
    expect(JSON.parse(request.body)).toEqual({
      aps: { alert: { title: payload.title, body: payload.body }, sound: 'default' },
      url: payload.url,
      tag: payload.tag,
    });
    const jwt = request.headers.authorization.replace('bearer ', '');
    const [header, claims, signature] = jwt.split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KEY123' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ iss: 'TEAM456', iat: 1000 });
    const ok = verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('uses the sandbox host for sandbox devices', async () => {
    const { pusher: apns, requests } = pusher(200);
    await apns.send({ ...sub, endpoint: apnsEndpoint('sandbox', token) }, payload);
    expect(requests[0].origin).toBe('https://api.sandbox.push.apple.com');
  });

  it('caches the provider token and refreshes it after the TTL', () => {
    let now = 1_000_000;
    const { pusher: apns } = pusher(200, '', () => now);
    const first = apns.providerToken();
    now += APNS_JWT_TTL_MS - 1;
    expect(apns.providerToken()).toBe(first);
    now += 2;
    expect(apns.providerToken()).not.toBe(first);
  });

  it.each([
    [410, '{"reason":"Unregistered"}'],
    [400, '{"reason":"BadDeviceToken"}'],
    [400, '{"reason":"DeviceTokenNotForTopic"}'],
  ])('reports gone on %i %s so the caller prunes', async (status, body) => {
    expect(await pusher(status, body).pusher.send(sub, payload)).toEqual({ outcome: 'gone' });
  });

  it('reports a transient error for other failures and never throws', async () => {
    expect(await pusher(500, '{"reason":"InternalServerError"}').pusher.send(sub, payload)).toEqual({
      outcome: 'error',
      status: 500,
    });
    const failing = new ApnsPusher({
      keyId: 'K',
      teamId: 'T',
      privateKey: pem,
      transport: async () => {
        throw new Error('network down');
      },
    });
    expect(await failing.send(sub, payload)).toEqual({ outcome: 'error' });
  });

  it('logs the status and reason of a rejection, never the device or provider token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { pusher: apns, requests } = pusher(400, '{"reason":"BadDeviceToken"}');
      await apns.send(sub, payload);
      await pusher(200).pusher.send(sub, payload);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0][0]);
      expect(line).toBe('APNs rejected a push: status=400 reason=BadDeviceToken');
      expect(line).not.toContain(token);
      expect(line).not.toContain(requests[0].headers.authorization.replace('bearer ', ''));
    } finally {
      warn.mockRestore();
    }
  });

  it('re-signs after Apple rejects the provider token', async () => {
    let now = 1_000_000;
    const { pusher: apns } = pusher(403, '{"reason":"ExpiredProviderToken"}', () => now);
    const first = apns.providerToken();
    await apns.send(sub, payload);
    now += 1000;
    expect(apns.providerToken()).not.toBe(first);
  });
});

describe('APNs endpoints', () => {
  it('round-trips and rejects malformed ones', () => {
    expect(parseApnsEndpoint(apnsEndpoint('sandbox', token))).toEqual({ environment: 'sandbox', token });
    expect(parseApnsEndpoint('apns:staging:' + token)).toBeNull();
    expect(parseApnsEndpoint('apns:production:xyz')).toBeNull();
  });
});

describe('createApnsPusherFromEnv', () => {
  it('is off by default and when config is missing, with a log line', () => {
    const log = vi.fn();
    expect(createApnsPusherFromEnv({}, log)).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
    expect(createApnsPusherFromEnv({ APNS_ENABLED: 'true', APNS_KEY_ID: 'K' }, log)).toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('APNs push disabled'));
    expect(
      createApnsPusherFromEnv(
        { APNS_ENABLED: 'true', APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T', APNS_PRIVATE_KEY: 'junk' },
        log,
      ),
    ).toBeUndefined();
  });

  it('builds one pusher when fully configured and routes apns: endpoints to it', async () => {
    const env = { APNS_ENABLED: 'true', APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T', APNS_PRIVATE_KEY: pem };
    const apns = createApnsPusherFromEnv(env);
    expect(apns?.name).toBe('apns');
    expect(createApnsPusherFromEnv(env)).toBe(apns);
    expect(createPusherFromEnv(env)?.name).toBe('apns');
  });
});

describe('RoutingPusher', () => {
  it('routes by scheme and never prunes when a transport is missing', async () => {
    const web = { name: 'web', send: vi.fn(async () => ({ outcome: 'sent' as const })) };
    const apns = { name: 'apns', send: vi.fn(async () => ({ outcome: 'sent' as const })) };
    const routing = new RoutingPusher({ web, apns });
    await routing.send(sub, payload);
    await routing.send(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } },
      payload,
    );
    expect(apns.send).toHaveBeenCalledTimes(1);
    expect(web.send).toHaveBeenCalledTimes(1);
    expect(await new RoutingPusher({ web }).send(sub, payload)).toEqual({ outcome: 'error' });
    expect(await routing.send({ endpoint: 'fcm:abc', keys: { p256dh: '', auth: '' } }, payload)).toEqual({
      outcome: 'error',
    });
  });
});
