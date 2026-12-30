import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { retryImport } from './retryImport.js';

describe('retryImport', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('recovers from one dropped request', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('dropped')).mockResolvedValue('module');
    const result = retryImport(load);
    await vi.runAllTimersAsync();
    expect(await result).toBe('module');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('gives up after three tries', async () => {
    const load = vi.fn().mockRejectedValue(new Error('dropped'));
    const result = expect(retryImport(load)).rejects.toThrow('dropped');
    await vi.runAllTimersAsync();
    await result;
    expect(load).toHaveBeenCalledTimes(3);
  });
});
