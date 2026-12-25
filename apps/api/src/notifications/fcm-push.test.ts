import { describe, expect, it, vi } from 'vitest';
import { InMemoryStore } from '../platform/store.js';
import { apnsEndpoint } from './apns-push.js';
import {
  FCM_ANDROID_CHANNEL_ID,
  FcmPusher,
  createFcmPusherFromEnv,
  fcmEndpoint,
  fcmMessage,
  parseFcmEndpoint,
} from './fcm-push.js';
import { emitSubmissionNotification } from './notify.js';
import { createPusherFromEnv, NoopPusher } from './pusher.js';
import { RoutingPusher } from './push-routing.js';

const token = 'dQw4w9WgXcQ:APA91bH' + 'x'.repeat(140);
const sub = { endpoint: fcmEndpoint(token), keys: { p256dh: '', auth: '' } };
const payload = {
  title: 'Draft ready',
  body: '“Sky” is playable.',
  url: 'https://www.gamedev.pl/status/t',
  tag: 'sub-1-x',
};

function fcmError(
  status: number,
  errorStatus: string,
  extra: { errorCode?: string; field?: string; message?: string },
) {
  const details: object[] = [];
  if (extra.errorCode) {
    details.push({ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: extra.errorCode });
  }
  if (extra.field) {
    details.push({ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: extra.field }] });
  }
  return new Response(
    JSON.stringify({ error: { code: status, message: extra.message ?? '', status: errorStatus, details } }),
    {
      status,
    },
  );
}

function pusher(respond: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const rejections: Array<[number, string]> = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as unknown as typeof fetch;
  const fcm = new FcmPusher({
    projectId: async () => 'demo-project',
    accessToken: async () => 'access-1',
    fetchImpl,
    onRejected: (status, reason) => rejections.push([status, reason]),
  });
  return { fcm, calls, rejections };
}

describe('FcmPusher', () => {
  it('posts an HTTP v1 message with the runtime access token', async () => {
    const { fcm, calls } = pusher(() => new Response(JSON.stringify({ name: 'projects/demo-project/messages/1' })));
    expect(await fcm.send(sub, payload)).toEqual({ outcome: 'sent' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://fcm.googleapis.com/v1/projects/demo-project/messages:send');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer access-1');
    expect(JSON.parse(calls[0].init.body as string)).toEqual(fcmMessage(token, payload));
  });

  it('builds a notification with the Android channel and the APNs data fields', () => {
    expect(FCM_ANDROID_CHANNEL_ID).toBe('default');
    expect(fcmMessage(token, { ...payload, tag: 't'.repeat(80) })).toEqual({
      message: {
        token,
        notification: { title: payload.title, body: payload.body },
        data: { url: payload.url, tag: 't'.repeat(80) },
        android: {
          priority: 'HIGH',
          notification: { channel_id: 'default', tag: 't'.repeat(64), sound: 'default' },
        },
      },
    });
  });

  it.each([
    ['404', () => fcmError(404, 'NOT_FOUND', { errorCode: 'UNREGISTERED' })],
    ['UNREGISTERED on another status', () => fcmError(400, 'INVALID_ARGUMENT', { errorCode: 'UNREGISTERED' })],
    ['SENDER_ID_MISMATCH', () => fcmError(403, 'PERMISSION_DENIED', { errorCode: 'SENDER_ID_MISMATCH' })],
    [
      'INVALID_ARGUMENT naming the token field',
      () => fcmError(400, 'INVALID_ARGUMENT', { errorCode: 'INVALID_ARGUMENT', field: 'message.token' }),
    ],
    [
      'INVALID_ARGUMENT about the registration token',
      () =>
        fcmError(400, 'INVALID_ARGUMENT', {
          errorCode: 'INVALID_ARGUMENT',
          message: 'The registration token is not a valid FCM registration token',
        }),
    ],
  ])('reports a dead token as gone: %s', async (_label, respond) => {
    const { fcm } = pusher(respond);
    expect(await fcm.send(sub, payload)).toEqual({ outcome: 'gone' });
  });

  it('keeps the device on other failures and never throws', async () => {
    const cases: Array<() => Response | Promise<Response>> = [
      () => fcmError(400, 'INVALID_ARGUMENT', { errorCode: 'INVALID_ARGUMENT', field: 'message.data' }),
      () => fcmError(401, 'UNAUTHENTICATED', { errorCode: 'THIRD_PARTY_AUTH_ERROR' }),
      () => fcmError(429, 'RESOURCE_EXHAUSTED', { errorCode: 'QUOTA_EXCEEDED' }),
      () => fcmError(503, 'UNAVAILABLE', { errorCode: 'UNAVAILABLE' }),
      () => new Response('<html>bad gateway</html>', { status: 502 }),
      () => Promise.reject(new Error('network down')),
    ];
    for (const respond of cases) {
      const { fcm } = pusher(respond);
      expect((await fcm.send(sub, payload)).outcome).toBe('error');
    }
    const failing = new FcmPusher({
      projectId: async () => 'demo-project',
      accessToken: async () => Promise.reject(new Error('no metadata server')),
      fetchImpl: vi.fn() as unknown as typeof fetch,
    });
    expect(await failing.send(sub, payload)).toEqual({ outcome: 'error' });
  });

  it('logs status and error code of a rejection, never the device or access token', async () => {
    const { fcm, rejections } = pusher(() => fcmError(404, 'NOT_FOUND', { errorCode: 'UNREGISTERED' }));
    await fcm.send(sub, payload);
    expect(rejections).toEqual([[404, 'UNREGISTERED']]);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const defaultLog = new FcmPusher({
      projectId: async () => 'demo-project',
      accessToken: async () => 'access-1',
      fetchImpl: (async () => fcmError(400, 'INVALID_ARGUMENT', { field: 'message.token' })) as unknown as typeof fetch,
    });
    await defaultLog.send(sub, payload);
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('FCM rejected a push: status=400 reason=INVALID_ARGUMENT');
    expect(logged).not.toContain(token);
    expect(logged).not.toContain('access-1');
    warn.mockRestore();
  });

  it('prunes a malformed fcm: endpoint without a request and ignores other schemes', async () => {
    const { fcm, calls } = pusher(() => new Response('{}'));
    expect(await fcm.send({ ...sub, endpoint: 'fcm:bad token!' }, payload)).toEqual({ outcome: 'gone' });
    expect(await fcm.send({ ...sub, endpoint: 'https://push.example/x' }, payload)).toEqual({ outcome: 'error' });
    expect(calls).toHaveLength(0);
  });
});

describe('FCM endpoints', () => {
  it('round-trips and rejects malformed ones', () => {
    expect(parseFcmEndpoint(fcmEndpoint(token))).toEqual({ token });
    expect(parseFcmEndpoint('fcm:short')).toBeNull();
    expect(parseFcmEndpoint(`fcm:${'a'.repeat(40)} x`)).toBeNull();
    expect(parseFcmEndpoint(apnsEndpoint('production', 'ab'.repeat(32)))).toBeNull();
  });
});

describe('createFcmPusherFromEnv', () => {
  const credentials = () => ({ projectId: async () => 'p', accessToken: async () => 'a' });

  it('is off unless FCM_ENABLED=true', () => {
    expect(createFcmPusherFromEnv({}, credentials)).toBeUndefined();
    expect(createFcmPusherFromEnv({ FCM_ENABLED: 'on' }, credentials)).toBeUndefined();
    expect(createFcmPusherFromEnv({ FCM_ENABLED: 'false' }, credentials)).toBeUndefined();
    expect(createFcmPusherFromEnv({ FCM_ENABLED: 'true' }, credentials)).toBeInstanceOf(FcmPusher);
  });

  it('leaves the routing pusher without an fcm transport when off', async () => {
    expect(createPusherFromEnv({})).toBeUndefined();
    const on = createPusherFromEnv({ FCM_ENABLED: 'true' });
    expect(on?.name).toBe('fcm');
    const webOnly = createPusherFromEnv({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' });
    expect(webOnly?.name).toBe('web-push');
    expect(await webOnly!.send(sub, payload)).toEqual({ outcome: 'error' });
  });
});

describe('RoutingPusher with FCM', () => {
  it('routes fcm: to FCM, apns: to APNs and the rest to Web Push', async () => {
    const web = new NoopPusher();
    const apns = Object.assign(new NoopPusher(), { name: 'apns' });
    const fcm = Object.assign(new NoopPusher(), { name: 'fcm' });
    const routing = new RoutingPusher({ web, apns, fcm });
    expect(routing.name).toBe('noop+apns+fcm');
    await routing.send(sub, payload);
    await routing.send({ ...sub, endpoint: apnsEndpoint('sandbox', 'ab'.repeat(32)) }, payload);
    await routing.send({ ...sub, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }, payload);
    expect(fcm.sent.map((s) => s.subscription.endpoint)).toEqual([sub.endpoint]);
    expect(apns.sent).toHaveLength(1);
    expect(web.sent.map((s) => s.subscription.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/abc']);
  });

  it('never prunes an fcm: device when the transport is off', async () => {
    const routing = new RoutingPusher({ web: new NoopPusher() });
    expect(await routing.send(sub, payload)).toEqual({ outcome: 'error' });
  });
});

describe('FCM through the notification fan-out', () => {
  const event = {
    uid: 'g:1',
    type: 'submission.published' as const,
    jobId: 42,
    gameTitle: 'Sky Dodge',
    statusToken: 'tok',
    slug: 'sky-dodge',
  };

  async function storeWithDevice() {
    const store = new InMemoryStore();
    await store.upsertUser({ uid: 'g:1', locale: 'en' });
    await store.savePushSubscription('g:1', sub);
    return store;
  }

  it('delivers the same payload fields as the other transports', async () => {
    const store = await storeWithDevice();
    const { fcm, calls } = pusher(() => new Response('{}'));
    await emitSubmissionNotification(
      { store, pusher: new RoutingPusher({ fcm }), appBaseUrl: 'https://www.gamedev.pl' },
      event,
    );
    const body = JSON.parse(calls[0].init.body as string);
    expect(body.message.token).toBe(token);
    expect(body.message.data).toEqual({ url: 'https://www.gamedev.pl/play/sky-dodge', tag: 'sub-42-published' });
    expect(body.message.notification.body).toContain('Sky Dodge');
    expect(await store.listPushSubscriptions('g:1')).toHaveLength(1);
  });

  it('drops a dead device and keeps one that failed transiently', async () => {
    const dead = await storeWithDevice();
    await emitSubmissionNotification(
      {
        store: dead,
        pusher: new RoutingPusher({ fcm: pusher(() => fcmError(404, 'NOT_FOUND', { errorCode: 'UNREGISTERED' })).fcm }),
      },
      event,
    );
    expect(await dead.listPushSubscriptions('g:1')).toHaveLength(0);

    const busy = await storeWithDevice();
    await emitSubmissionNotification(
      { store: busy, pusher: new RoutingPusher({ fcm: pusher(() => fcmError(503, 'UNAVAILABLE', {})).fcm }) },
      event,
    );
    expect(await busy.listPushSubscriptions('g:1')).toHaveLength(1);
  });
});
