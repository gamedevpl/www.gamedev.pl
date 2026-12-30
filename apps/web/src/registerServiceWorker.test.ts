import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const register = vi.fn(() => Promise.resolve());
let supported = true;
vi.mock('./serviceWorkerSupport.js', () => ({ hasServiceWorkerSupport: () => supported }));

function page(readyState: DocumentReadyState) {
  const target = new EventTarget();
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', { readyState });
  vi.stubGlobal('navigator', { serviceWorker: { register } });
  return target;
}

describe('registerServiceWorker', () => {
  beforeEach(() => {
    vi.resetModules();
    register.mockClear();
    supported = true;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('registers once on a loaded page', async () => {
    page('complete');
    const { registerServiceWorker } = await import('./registerServiceWorker.js');
    registerServiceWorker();
    registerServiceWorker();
    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js');
  });

  it('waits for the load event', async () => {
    const target = page('interactive');
    const { registerServiceWorker } = await import('./registerServiceWorker.js');
    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
    target.dispatchEvent(new Event('load'));
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('does nothing without service worker support', async () => {
    supported = false;
    page('complete');
    const { registerServiceWorker } = await import('./registerServiceWorker.js');
    registerServiceWorker();
    expect(register).not.toHaveBeenCalled();
  });
});
