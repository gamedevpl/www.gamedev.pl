// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseGameLandingMessage } from '@gamedevpl/contract';
import { landingMetrics } from './landingMetrics.js';

const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 202 }));
const sent = () => send.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', send);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  sessionStorage.clear();
  window.history.pushState(null, '', '/games/test?utm_source=X&utm_medium=social&utm_campaign=demo&email=user');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  send.mockClear();
  sessionStorage.clear();
  window.history.pushState(null, '', '/');
});
it('counts one opening across frame refreshes and groups rapid reloads for this game in this tab', () => {
  const page = landingMetrics('test', 'page-ticket');
  const stop = page.show();
  stop();
  page.show()();
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toEqual({
    slug: 'test',
    ticket: 'page-ticket',
    tags: { utmSource: 'x', utmMedium: 'social', utmCampaign: 'demo' },
    signals: ['views', 'visits'],
  });
  landingMetrics('test', 'reload-ticket').show()();
  landingMetrics('other', 'other-ticket').show()();
  vi.advanceTimersByTime(1800000);
  landingMetrics('test', 'reload-ticket').show()();
  expect(sent().map((s) => s.signals)).toEqual([
    ['views', 'visits'],
    ['views'],
    ['views', 'visits'],
    ['views', 'visits'],
  ]);
  expect(sent()[0].ticket).not.toEqual(sent()[1].ticket);
  expect(sessionStorage.getItem('gdpl:landing:last:test')).not.toContain(sent()[0].ticket);
});
it('requires a visible landing, batches scroll milestones and flushes once on hide', async () => {
  const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const page = landingMetrics('test', 'page-ticket');
  const stop = page.show();
  page.scroll(50);
  expect(send).not.toHaveBeenCalled();
  visibility.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  page.scroll(90);
  page.scroll(25);
  page.mark('plays');
  page.mark('plays');
  visibility.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  stop();
  vi.runAllTimers();
  expect(sent()[1].signals).toEqual(['scroll25', 'scroll50', 'scroll75', 'scroll90', 'plays']);
  expect(sent()).toHaveLength(2);
  expect(send.mock.calls[1]?.[1]).toMatchObject({ keepalive: true, referrerPolicy: 'origin' });
});
it('does not silently credit a partial, duplicate or overlong campaign tag', () => {
  for (const query of [
    'utm_source=x&utm_source=y',
    'utm_source=x&utm_medium=bad%20value',
    'utm_source=x&utm_campaign=' + 'a'.repeat(41),
  ]) {
    window.history.pushState(null, '', '/games/test?' + query);
    landingMetrics('test', 'reload-ticket').show()();
    expect(sent().at(-1).tags).toBeNull();
  }
});
it('rejects unknown depths, treats markup as untrusted and tolerates unavailable tab storage', () => {
  const signal = { source: 'gamedev-landing', type: 'scroll-depth', depth: 100 };
  expect(parseGameLandingMessage(signal)).toEqual(signal);
  expect(parseGameLandingMessage({ ...signal, depth: '100' })).toBeNull();
  expect(parseGameLandingMessage({ ...signal, depth: 83 })).toBeNull();
  window.history.pushState(null, '', '/games/test?utm_source=a@b.com');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('disabled');
  });
  landingMetrics('test', 'reload-ticket').show()();
  expect(sent()[0].tags).toBeNull();
});

it('carries the opening on a quick exit without generating a new ticket', () => {
  const page = landingMetrics('test', 'page-ticket');
  const stop = page.show();
  page.mark('plays');
  stop();
  expect(sent()[1].ticket).toBe(sent()[0].ticket);
  expect(sent()[1].signals).toEqual(['plays', 'views', 'visits']);
  landingMetrics('test', '').show()();
  expect(sent()).toHaveLength(2);
});
