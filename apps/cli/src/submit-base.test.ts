import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { createApi } from './api.js';
import { writeBase, writeGameFiles } from './checkout.js';
import { memoryStore } from './keychain.js';
import { submitGame } from './submit.js';
import { EXIT_REFUSED } from './exit-codes.js';

const SLUG = 'ghost-roads';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function checkout(files: Array<{ path: string; content: string }>, version = 'v1'): string {
  const dest = mkdtempSync(join(tmpdir(), 'gdpl-sub-'));
  writeGameFiles(dest, SLUG, files);
  writeBase(dest, version, files);
  writeFileSync(join(dest, '.gamedev-slug'), SLUG);
  return dest;
}

it('reports a base the platform no longer accepts and keeps local files', async () => {
  const dest = checkout([{ path: 'game.ts', content: 'A' }]);
  writeFileSync(join(dest, 'games', SLUG, 'game.ts'), 'B');
  const api = createApi({
    origin: 'https://www.gamedev.pl',
    store: memoryStore({ accessToken: 't', tokenType: 'Bearer', scope: 'creator' }),
    fetch: async (url) => {
      const path = String(url);
      if (path.endsWith('/versions')) {
        return json({ versions: [{ version: 'v1', createdAt: '2026-09-01', sourceFiles: ['game.ts'] }] });
      }
      if (path.includes('/tree')) return json({ version: 'v1', files: [{ path: 'game.ts', content: 'A' }] });
      if (path.endsWith('/sources/session'))
        return json({ locked: false, canTakeOver: false, jobId: 1, generation: 1 });
      if (path.endsWith('/sources')) return json({ files: [] });
      if (path.endsWith('/sources/stage')) return json({ accepted: true });
      if (path.endsWith('/sources/deliver')) {
        return json({ error: 'base_changed', message: 'The newest build is no longer v1. Sync your copy.' }, 409);
      }
      return json({}, 404);
    },
  });
  await expect(submitGame({ api, slug: SLUG, dest, run: () => ({ status: 0, stderr: '' }) })).rejects.toMatchObject({
    exitCode: EXIT_REFUSED,
    message: expect.stringContaining('newer version'),
    next: expect.stringContaining('pull'),
  });
  expect(readFileSync(join(dest, 'games', SLUG, 'game.ts'), 'utf8')).toBe('B');
});
