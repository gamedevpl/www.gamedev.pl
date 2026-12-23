import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, expect, it } from 'vitest';
import { registerPlayLinkShell } from './play-link-shell.js';

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

it('serves the live shell from the web build, uncached', async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'play-link-shell-'));
  await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>live shell</title>');
  const app = Fastify();
  registerPlayLinkShell(app, dir);
  const response = await app.inject({ method: 'GET', url: '/api/draft-play/open/sky-dodge' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toContain('text/html');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
  expect(response.body).toContain('live shell');
  await app.close();
});
