import type { FastifyInstance } from 'fastify';
import rateLimit from 'fastify-rate-limit';
import type WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyZoneTicket } from '@gamedevpl/zone-core';
import { createFrameLimiter } from '@gamedevpl/contract';
import { SpectatorMeter, type SpectatorTrip } from './spectator-brake.js';
import { Allowance, GRACE, UNCHANGED, type Ledger } from './spectator-budget.js';

export interface SpectatorOptions {
  ledger: Ledger;
  limit?: number;
  dailyLimit?: number;
  maxViewers?: number;
  minuteLimit?: number;
}
const MAX_BATCH = 64 * 1024;
const MAX_BACKLOG = 512 * 1024;
const reasons = ['brake', 'budget', 'disabled', 'expired', 'busy', 'ended', 'slow', 'protocol', 'full', 'offline'];
function close(socket: WebSocket, reason: string) {
  socket.close(4000, reasons.includes(reason) ? reason : 'unavailable');
}
export async function registerSpectators(
  app: FastifyInstance,
  secret: string,
  options: SpectatorOptions,
  maxPerIp: number,
) {
  const viewers = new Set<WebSocket>();
  const outstanding = new WeakMap<WebSocket, number[]>();
  const admission = createFrameLimiter(120);
  const byIp = new Map<string, number>();
  const owner = randomUUID();
  const meter = new SpectatorMeter(options.minuteLimit);
  let minuteBytes = 0;
  let tripped: SpectatorTrip | undefined;
  let pendingTrip: SpectatorTrip | undefined;
  const maxViewers = Math.min(100, options.maxViewers ?? 100);
  let publisher: WebSocket | undefined;
  let budget: Allowance | undefined;
  let last = 0,
    seq = 0,
    pending = 0;
  let history: Buffer[] = [];
  let historyBytes = 0;
  let work = Promise.resolve();
  function serial(fn: () => Promise<void>) {
    work = work.then(fn).catch((err: unknown) => {
      const reason = err instanceof Error ? err.message : 'unavailable';
      finish(reason);
    });
  }
  function finish(reason: string) {
    const active = budget;
    budget = undefined;
    if (active && reason !== 'brake' && reason !== 'shutdown' && reason !== 'busy')
      void active.end().catch(() => app.log.warn('spectator close failed'));
    for (const socket of viewers) close(socket, reason);
    viewers.clear();
    if (publisher) close(publisher, reason);
    publisher = undefined;
    history = [];
    historyBytes = seq = 0;
  }
  async function persistTrip(event: SpectatorTrip) {
    await options.ledger((row) => {
      if (!row.enabled && row.brake && (!row.session || row.session.ended)) return UNCHANGED;
      row.enabled = false;
      row.brake = event;
      if (row.session) row.session.ended = true;
    });
    pendingTrip = undefined;
  }
  async function trip(event: SpectatorTrip) {
    // Stop delivery immediately. Keep requests open through the ledger commit.
    pendingTrip = tripped = event;
    budget = undefined;
    for (const wait of [0, 100, 500]) {
      if (wait) await delay(wait);
      try {
        await persistTrip(event);
        break;
      } catch {
        if (!wait) app.log.warn('retrying spectator brake write');
      }
    }
    if (pendingTrip) app.log.error('spectator brake active locally, ledger write failed');
    finish('brake');
  }
  function state() {
    return {
      id: budget?.id,
      ready: !!budget && !!publisher && !!history.length,
      viewers: viewers.size,
      maxViewers,
      minuteBytes: budget ? minuteBytes : meter.sample(),
      minuteLimit: meter.limit,
      used: budget?.used,
      limit: budget?.limit,
      daily: budget?.daily,
      dailyLimit: budget?.dailyLimit,
      until: budget?.until,
    };
  }
  await app.register(rateLimit, { global: false });
  const controlLimits = { bodyLimit: 4096, config: { rateLimit: { max: 120, timeWindow: 60_000 } } };
  app.post('/spectators/control', controlLimits, async (req, reply) => {
    const { ticket, enabled } = (req.body as { ticket: string; enabled?: boolean }) ?? {};
    let claims;
    try {
      claims = verifyZoneTicket(ticket, secret);
    } catch {
      return reply.code(403).send();
    }
    if (claims.slug !== 'knights' || claims.zone !== 'live-control') return reply.code(403).send();
    if (claims.player === 'status') return state();
    const alarm = /^brake-[a-f0-9]{64}$/.test(claims.player);
    if (!alarm && claims.player !== 'admin') return reply.code(403).send();
    // Serialize resets with trips. Control errors propagate to the HTTP caller.
    const response = work.then(() => control(claims.player, alarm, enabled));
    work = response.then(
      () => undefined,
      () => undefined,
    );
    return response;
  });

  async function control(player: string, alarm: boolean, enabled?: boolean) {
    if (pendingTrip) await persistTrip(pendingTrip);
    let duplicate = false;
    const row = await options.ledger(
      alarm || typeof enabled === 'boolean'
        ? (s) => {
            if (alarm) {
              duplicate = s.incidents?.includes(player) ?? false;
              if (duplicate) return UNCHANGED;
              s.incidents = [...(s.incidents ?? []).slice(-19), player];
              s.enabled = false;
              s.brake = { source: 'cloud', at: Date.now() };
              if (s.session) s.session.ended = true;
            } else if (typeof enabled === 'boolean') {
              if (enabled && !s.enabled) delete s.brake;
              s.enabled = enabled;
              if (!enabled && s.session) s.session.ended = true;
            }
          }
        : undefined,
    );
    if (!alarm && enabled === true && tripped) {
      meter.reset();
      minuteBytes = 0;
      tripped = undefined;
    }
    if (!row.enabled) {
      tripped ??= row.brake;
      finish(tripped ? 'brake' : 'disabled');
    }
    return {
      ...state(),
      enabled: row.enabled && !tripped,
      ...(alarm ? { duplicate } : {}),
      brake: tripped ?? row.brake,
      daily: budget?.daily ?? (row.day === new Date().toISOString().slice(0, 10) ? row.daily : 0),
    };
  }

  async function distribute(sender: WebSocket, bytes: Buffer) {
    const current = budget;
    if (!current || sender !== publisher) return;
    const full = bytes[0] === 1;
    const number = bytes.readUInt32BE(1);
    if (!full && bytes[0] !== 2) throw Error('protocol');
    if (!full && (number !== seq + 1 || !history.length)) {
      if (history.length || seq === 0) {
        sender.send(JSON.stringify({ type: 'resync', ...state() }));
        for (const v of viewers) v.send(JSON.stringify({ type: 'paused' }));
      }
      history = [];
      historyBytes = 0;
      seq = -1;
      return;
    }
    if (full) {
      if (seq === -1) for (const v of viewers) outstanding.set(v, []);
      history = [];
      historyBytes = 0;
    }
    history.push(bytes);
    historyBytes += bytes.length;
    if (historyBytes > MAX_BACKLOG || history.length > 40) throw Error('protocol');
    seq = number;
    last = Date.now();
    const targets = [...viewers].filter((v) => {
      if (v.bufferedAmount > MAX_BACKLOG || (outstanding.get(v)?.length ?? 0) >= 16) {
        close(v, 'slow');
        viewers.delete(v);
        return false;
      }
      return v.readyState === 1;
    });
    await current.take(targets.length * bytes.length);
    if (current !== budget) return;
    for (const v of targets) {
      outstanding.get(v)?.push(number);
      v.send(bytes);
    }
    if (current.used >= current.limit || current.daily >= current.dailyLimit) finish('budget');
  }

  app.get('/spectators/ws', { websocket: true }, (socket, req) => {
    const ip = req.ip;
    const count = byIp.get(ip) ?? 0;
    if (!admission.allow(Date.now()) || count >= maxPerIp || pending >= 110) return close(socket, 'full');
    byIp.set(ip, count + 1);
    pending++;
    let role: 'new' | 'waiting' | 'viewer' | 'publisher' = 'new';
    let queued = 0,
      size = 0;
    let parts: Buffer[] = [];
    const frameRate = createFrameLimiter(96);
    const updates = createFrameLimiter(10);
    const timeout = setTimeout(() => close(socket, 'protocol'), 5000);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(timeout);
      const n = (byIp.get(ip) ?? 1) - 1;
      if (n > 0) byIp.set(ip, n);
      else byIp.delete(ip);
      pending--;
      viewers.delete(socket);
      if (socket === publisher) {
        publisher = undefined;
        last = Date.now();
        for (const v of viewers) v.send(JSON.stringify({ type: 'paused' }));
      }
    });
    socket.on('message', (raw, binary) => {
      if (tripped && role !== 'new') return;
      if (!frameRate.allow(Date.now())) return close(socket, 'protocol');
      if (role === 'new') {
        let claims;
        try {
          claims = verifyZoneTicket(String(raw), secret);
        } catch {
          return close(socket, 'protocol');
        }
        if (claims.slug !== 'knights' || !/^live-[a-f0-9-]{36}$/.test(claims.zone)) return close(socket, 'protocol');
        const id = claims.zone.slice(5);
        role = 'waiting';
        serial(async () => {
          if (socket.readyState !== 1) return;
          if (claims.player === 'publish') {
            if (tripped) return close(socket, 'brake');
            if (publisher || (budget && budget.id !== id)) return close(socket, 'busy');
            const credit =
              budget ?? new Allowance(options.ledger, id, claims.expiresAt, owner, options.limit, options.dailyLimit);
            try {
              await credit.take(0);
            } catch (e) {
              return close(socket, e instanceof Error ? e.message : 'unavailable');
            }
            if (socket.readyState !== 1) return;
            if (tripped) return close(socket, 'brake');
            budget = credit;
            publisher = socket;
            for (const viewer of viewers) outstanding.set(viewer, []);
            history = [];
            seq = historyBytes = 0;
            last = Date.now();
            role = 'publisher';
            socket.send(JSON.stringify({ type: 'ready', ...state() }));
          } else if (claims.player === 'view') {
            if (!budget || id !== budget.id || !history.length || !publisher) return close(socket, 'offline');
            if (viewers.size >= maxViewers) return close(socket, 'full');
            const current = budget;
            try {
              await current.take(historyBytes);
            } catch (error) {
              close(socket, error instanceof Error ? error.message : 'unavailable');
              throw error;
            }
            if (socket.readyState !== 1 || current !== budget) return;
            viewers.add(socket);
            socket.once('close', meter.watch(req.raw.socket));
            outstanding.set(socket, [seq]);
            role = 'viewer';
            for (const packet of history) socket.send(packet);
            if (current.used >= current.limit || current.daily >= current.dailyLimit) finish('budget');
          } else return close(socket, 'protocol');
          clearTimeout(timeout);
        });
        return;
      }
      if (role === 'viewer' && !binary && /^ack:\d{1,10}$/.test(String(raw))) {
        const queue = outstanding.get(socket);
        const index = queue?.indexOf(Number(String(raw).slice(4))) ?? -1;
        if (index >= 0) queue?.splice(0, index + 1);
        return;
      }
      if (role !== 'publisher' || publisher !== socket) return close(socket, 'protocol');
      if (!binary && String(raw) === 'end') {
        serial(async () => {
          if (socket === publisher) finish('ended');
        });
        return;
      }
      if (!binary || !Buffer.isBuffer(raw) || raw.length < 2 || raw[0] > 1) return close(socket, 'protocol');
      size += raw.length - 1;
      if (size > MAX_BATCH) return close(socket, 'protocol');
      parts.push(raw.subarray(1));
      if (raw[0] === 0) return;
      if (size <= 5 || queued >= 8 || !updates.allow(Date.now())) return close(socket, 'protocol');
      const packet = Buffer.concat(parts);
      parts = [];
      size = 0;
      queued++;
      serial(async () => {
        queued--;
        await distribute(socket, packet);
      });
    });
  });
  const timer = setInterval(() => {
    if (!budget) return;
    if (Date.now() - last > GRACE) return finish('offline');
    if (publisher?.readyState === 1) publisher.send(JSON.stringify({ type: 'status', ...state() }));
    serial(async () => {
      if (!budget) return;
      minuteBytes = meter.sample();
      if (minuteBytes >= meter.limit) return trip({ at: Date.now(), source: 'sockets', bytes: minuteBytes });
      await budget.take(0);
    });
  }, 1000);
  timer.unref();
  app.addHook('preClose', async () => {
    clearInterval(timer);
    await work;
    finish('shutdown');
  });
}
