import { afterEach, describe, expect, it, vi } from 'vitest';
import { putGameSave } from './gameSaveApi.js';

describe('putGameSave', () => {
  afterEach(() => vi.unstubAllGlobals());

  const keepaliveFor = async (data: string) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await putGameSave('crypt-delver', data, 1);
    return fetchMock.mock.calls[0][1].keepalive;
  };

  it('keeps a small save alive past the tab closing', async () => {
    expect(await keepaliveFor('{"level":2}')).toBe(true);
  });

  it('sends a save past the keepalive quota as an ordinary request', async () => {
    // Browsers fail a keepalive body over 64 KiB.
    expect(await keepaliveFor(JSON.stringify({ blob: 'x'.repeat(100 * 1024) }))).toBe(false);
  });
});
