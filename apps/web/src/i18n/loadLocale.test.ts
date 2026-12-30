import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLocaleWithRetry } from './loadLocale.js';

describe('loadLocaleWithRetry', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('recovers from one dropped request', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ hello: 'hi' });
    const result = loadLocaleWithRetry('en', load);
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ hello: 'hi' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('gives up after three tries so the page can still render', async () => {
    const load = vi.fn().mockRejectedValue(new Error('offline'));
    const result = expect(loadLocaleWithRetry('en', load)).rejects.toThrow('offline');
    await vi.runAllTimersAsync();
    await result;
    expect(load).toHaveBeenCalledTimes(3);
  });
});
