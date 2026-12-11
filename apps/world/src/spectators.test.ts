import { afterEach, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createNodeVmCage, mintZoneTicket } from '@gamedevpl/zone-core';
import WebSocket from 'ws';
import { Allowance, configuredSpectatorHost, GRACE, memoryLedger } from './spectator-budget.js';
import { buildWorldApp, type WorldApp, type WorldAppOptions } from './app.js';

describe('prepaid viewer traffic', () => {
  const now = Date.parse('2026-01-01T23:59:00Z');
  const until = now + 7200000;
  it('only one owner wins, lost credit is still charged across restarts', async () => {
    const store = memoryLedger(true);
    const first = new Allowance(store, 'fight', until, 'a', 100, 200);
    const second = new Allowance(store, 'fight', until, 'b', 100, 200);
    const results = await Promise.allSettled([first.take(40, now), second.take(60, now)]);
    expect(results.map((x) => x.status)).toEqual(['fulfilled', 'rejected']);
    await second.take(0, now + GRACE + 1);
    expect(second.used).toBe(100);
    await expect(second.take(1, now + GRACE + 2)).rejects.toThrow('budget');
    await expect(first.take(10, now + GRACE + 2)).rejects.toThrow('busy');
    await expect(second.take(0, until)).rejects.toThrow('expired');
  });
  it('retains the daily charge across sessions and releases it only at UTC midnight', async () => {
    const store = memoryLedger(true);
    const first = new Allowance(store, 'one', until, 'a', 80, 100);
    const second = new Allowance(store, 'two', until + 1000, 'a', 80, 100);
    await first.take(80, now);
    await expect(second.take(1, now + 1)).rejects.toThrow('busy');
    await first.end();
    await second.take(20, now + 2);
    await expect(second.take(1, now + 3)).rejects.toThrow('budget');
    await second.take(60, now + 60000);
    expect(second.used).toBe(80);
    expect(second.daily).toBe(60);
    await expect(first.take(1, now + 62000)).rejects.toThrow('busy');
  });
});

describe('spectator socket', () => {
  const secret = randomUUID();
  const zone = 'live-' + randomUUID();
  const full = Buffer.of(1, 0, 0, 0, 1, 7);
  const delta = Buffer.of(2, 0, 0, 0, 2, 8);
  const sockets: WebSocket[] = [];
  let server: WorldApp, url: string;
  const ticket = (player: string, scope = zone) =>
    mintZoneTicket({ slug: 'knights', zone: scope, player, expiresAt: Date.now() + 60000 }, secret);
  async function host(spectators: WorldAppOptions['spectators']) {
    server = await buildWorldApp({
      secret,
      cage: createNodeVmCage(),
      source: { load: async () => null },
      schemas: { getSchema: async () => null },
      store: { load: async () => null, save: async () => {} },
      spectators,
    });
  }
  it('omits both routes until the host opts in', async () => {
    await host(configuredSpectatorHost({}));
    expect(server.app.hasRoute({ method: 'GET', url: '/spectators/ws' })).toBe(false);
    expect(server.app.hasRoute({ method: 'POST', url: '/spectators/control' })).toBe(false);
    expect(configuredSpectatorHost({ ZONE_SPECTATORS: '0' })).toBeUndefined();
    expect(configuredSpectatorHost({ ZONE_SPECTATORS: '1', ZONE_STORE: 'memory' })).toBeDefined();
  });
  async function start(limit = 10000) {
    await host({ ledger: memoryLedger(true), limit });
    url = (await server.app.listen({ host: '127.0.0.1', port: 0 })).replace('http', 'ws') + '/spectators/ws';
    const publisher = await connect('publish');
    await once(publisher, 'message');
    publisher.send(Buffer.concat([Buffer.of(1), full]));
    return publisher;
  }
  async function connect(role: string) {
    const sock = new WebSocket(url);
    sockets.push(sock);
    await once(sock, 'open');
    sock.send(ticket(role));
    return sock;
  }
  afterEach(async () => {
    sockets.splice(0).forEach((s) => s.terminate());
    await server?.app.close();
  });
  it('replays the snapshot and deltas, and never accepts writes by viewers', async () => {
    const publisher = await start();
    publisher.send(Buffer.concat([Buffer.of(1), delta]));
    const viewer = await connect('view');
    const packets: Buffer[] = [];
    viewer.on('message', (b) => packets.push(b));
    await expect.poll(() => packets.length).toEqual(2);
    expect(packets).toEqual([full, delta]);
    viewer.send('end');
    expect(String((await once(viewer, 'close'))[1])).toBe('protocol');
    const duplicate = await connect('publish');
    expect(String((await once(duplicate, 'close'))[1])).toBe('busy');
    const late = await connect('view');
    expect((await once(late, 'message'))[0]).toEqual(full);
  });
  it('charges replay and each recipient before sending, then ends only spectating', async () => {
    const publisher = await start(23);
    const a = await connect('view');
    await once(a, 'message');
    const b = await connect('view');
    await once(b, 'message');
    const closed = Promise.all([a, b, publisher].map((s) => once(s, 'close')));
    publisher.send(Buffer.concat([Buffer.of(1), delta]));
    expect((await closed).map((r) => String(r[1]))).toEqual(['budget', 'budget', 'budget']);
    expect((await server.app.inject({ url: '/health' })).statusCode).toBe(200);
  });
  it('requests a fresh snapshot after a missing delta and keeps the viewers', async () => {
    const publisher = await start();
    const viewer = await connect('view');
    await once(viewer, 'message');
    const sync = once(publisher, 'message');
    const pause = once(viewer, 'message');
    publisher.send(Buffer.of(1, 2, 0, 0, 0, 3, 7));
    expect(JSON.parse(String((await sync)[0])).type).toBe('resync');
    expect(JSON.parse(String((await pause)[0])).type).toBe('paused');
    publisher.send(Buffer.concat([Buffer.of(1), full]));
    expect((await once(viewer, 'message'))[0]).toEqual(full);
  });
  it('limits spectator control per IP without affecting health or other callers', async () => {
    await host({ ledger: memoryLedger(true) });
    const status = (remoteAddress: string) =>
      server.app.inject({
        method: 'POST',
        url: '/spectators/control',
        remoteAddress,
        payload: { ticket: ticket('status', 'live-control') },
      });
    for (let i = 0; i < 120; i++) expect((await status('192.0.2.1')).statusCode).toBe(200);
    expect((await status('192.0.2.1')).statusCode).toBe(429);
    expect((await status('192.0.2.2')).statusCode).toBe(200);
    expect((await server.app.inject({ url: '/health', remoteAddress: '192.0.2.1' })).statusCode).toBe(200);
  });
  it('allows only the operator to stop the pilot', async () => {
    const publisher = await start();
    const control = (role: string) =>
      server.app.inject({
        method: 'POST',
        url: '/spectators/control',
        payload: { ticket: ticket(role, 'live-control'), enabled: false },
      });
    expect((await control('view')).statusCode).toBe(403);
    const closed = once(publisher, 'close');
    expect((await control('admin')).json().enabled).toBe(false);
    expect(String((await closed)[1])).toBe('disabled');
    const blocked = await connect('publish');
    expect(String((await once(blocked, 'close'))[1])).toBe('disabled');
  });
});
