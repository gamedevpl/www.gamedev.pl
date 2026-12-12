import type { FastifyInstance } from 'fastify';
import { randomUUID, createHash } from 'node:crypto';
import { mintZoneTicket } from '@gamedevpl/zone-core';
import { isAdminSession } from '../platform/admin-session.js';

export interface SpectatorConfig {
  hostUrl: string;
  secret: string;
  publisherUid: string;
  loadBundle: () => Promise<string>;
}

export function configuredSpectators(): SpectatorConfig | undefined {
  const {
    ZONE_HOST_URL: hostUrl,
    ZONE_TICKET_SECRET: secret,
    SPECTATOR_PUBLISHER_UID: publisherUid,
    SPECTATOR_ARTIFACT: artifact,
  } = process.env;
  if (!hostUrl || !secret || !publisherUid || !artifact) return;
  const [url, sha] = artifact.split('#');
  if (!url.startsWith('https://storage.googleapis.com/') || !/^[a-f0-9]{64}$/.test(sha)) return;
  return {
    hostUrl,
    secret,
    publisherUid,
    loadBundle: async () => {
      const result = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!result.ok) throw Error('spectator bundle unavailable');
      const body = await result.text();
      if (createHash('sha256').update(body).digest('hex') !== sha) throw Error('spectator bundle mismatch');
      return body;
    },
  };
}

export function registerSpectatorRoutes(app: FastifyInstance, adminUids: Set<string>, config?: SpectatorConfig) {
  if (!config) return;
  const { hostUrl, secret, publisherUid, loadBundle } = config;
  const socketUrl = new URL('/spectators/ws', hostUrl);
  socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  let bundle: Promise<{ format: string; slug: string; fieldVersion: string; html: string }> | undefined;
  function viewer() {
    return (bundle ??= loadBundle()
      .then((raw) => {
        const parsed = JSON.parse(raw);
        if (
          parsed.slug !== 'knights' ||
          parsed.format !== 'knights-field-v1' ||
          !/^[a-f0-9]{64}$/.test(parsed.fieldVersion) ||
          typeof parsed.html !== 'string' ||
          raw.length > 2_000_000
        )
          throw Error('unsupported spectator bundle');
        return parsed;
      })
      .catch((error) => {
        bundle = undefined;
        throw error;
      }));
  }
  function ticket(zone: string, player: string, ttl = 60_000) {
    return mintZoneTicket({ zone, player, slug: 'knights', expiresAt: Date.now() + ttl }, secret);
  }
  async function control(role = 'status', enabled?: boolean) {
    const res = await fetch(new URL('/spectators/control', hostUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ ticket: ticket('live-control', role), enabled }),
    });
    if (!res.ok) throw Error('spectator host unavailable');
    return (await res.json()) as {
      id?: string;
      ready: boolean;
      enabled?: boolean;
      duplicate?: boolean;
      maxViewers: number;
      viewers: number;
    };
  }
  const limits = { config: { rateLimit: { max: 60, timeWindow: 60_000 } } };
  let active: ReturnType<typeof control> | undefined,
    expires = 0;
  function status() {
    if (!active || Date.now() > expires) {
      expires = Date.now() + 1500;
      active = control();
    }
    return active;
  }
  app.get('/api/admin/spectators', limits, async (req, reply) => {
    if (!isAdminSession(req, adminUids)) return reply.code(404).send();
    return control('admin');
  });
  app.post('/api/admin/spectators', limits, async (req, reply) => {
    if (!isAdminSession(req, adminUids)) return reply.code(404).send();
    const enabled = (req.body as { enabled?: boolean })?.enabled;
    if (typeof enabled !== 'boolean') return reply.code(400).send();
    const result = await control('admin', enabled);
    expires = 0;
    return result;
  });
  app.post(
    '/api/live/knights/publish',
    { config: { rateLimit: { max: 6, timeWindow: 60_000 } } },
    async (req, reply) => {
      if (
        req.user?.uid !== publisherUid ||
        req.user.tier === 'blocked' ||
        !['token', 'session'].includes(req.authMethod ?? '')
      )
        return reply.code(403).send();
      const { format, fieldVersion } = await viewer();
      const offered = req.body as { format?: string; fieldVersion?: string };
      if (offered?.format !== format || offered.fieldVersion !== fieldVersion) return reply.code(409).send();
      const id = randomUUID();
      reply.header('Cache-Control', 'no-store');
      return { id, format, fieldVersion, socketUrl: socketUrl.href, ticket: ticket('live-' + id, 'publish', 7200_000) };
    },
  );
  app.get('/api/live/knights', limits, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const s = await status();
    return { id: s.ready ? s.id : null };
  });
  app.get<{ Params: { id: string } }>('/api/live/knights/:id', limits, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const s = await status();
    if (!s.id || s.id !== req.params.id) return reply.code(404).send();
    if (!s.ready) return reply.code(503).send();
    if (s.viewers >= s.maxViewers) return reply.code(409).send();
    const { format } = await viewer();
    return { format, socketUrl: socketUrl.href, ticket: ticket('live-' + s.id, 'view') };
  });
  app.get<{ Params: { id: string } }>('/api/live/knights/:id/renderer', limits, async (req, reply) => {
    const s = await status();
    if (!s.id || s.id !== req.params.id) return reply.code(404).send();
    reply.header('Cache-Control', 'private, max-age=3600');
    return viewer();
  });
  return async (incident: string) => {
    const hash = createHash('sha256').update(incident).digest('hex');
    const result = await control('brake-' + hash);
    if (result.duplicate) return false;
    if (result.enabled !== false) throw Error('spectator brake not confirmed');
    expires = 0;
    return true;
  };
}

export function isSpectatorRead(method: string, url: string) {
  return method === 'GET' && /^\/api\/live\/knights(?:\/[a-f0-9-]{36}(?:\/renderer)?)?$/.test(url);
}
