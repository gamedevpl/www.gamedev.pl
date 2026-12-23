// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { DRAFT_PLAY_OPEN_PREFIX } from '@gamedevpl/contract';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function navigate(destination: string, path = '/play/rainbow-surfer') {
  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(source, {
    URL,
    Response,
    fetch: vi.fn(),
    self: {
      location: { origin: 'https://example.test' },
      addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener),
    },
  });
  const respondWith = vi.fn();
  // Node's Request refuses mode 'navigate'; a plain object stands in.
  const request = { method: 'GET', mode: 'navigate', destination, url: `https://example.test${path}` };
  listeners.get('fetch')!({ request, respondWith, waitUntil: () => {} });
  return respondWith;
}

describe('framed navigations', () => {
  it.each(['iframe', 'frame'])('leave %s navigations to the network and its frame headers', (destination) => {
    expect(navigate(destination)).not.toHaveBeenCalled();
  });

  it('still answers top-level navigations itself', () => {
    expect(navigate('document')).toHaveBeenCalledTimes(1);
  });
});

// An installed worker's old shell cannot redeem a play code.
describe('app play links', () => {
  it('reach the network even as top-level navigations', () => {
    expect(navigate('document', `${DRAFT_PLAY_OPEN_PREFIX}sky-dodge`)).not.toHaveBeenCalled();
  });
});
