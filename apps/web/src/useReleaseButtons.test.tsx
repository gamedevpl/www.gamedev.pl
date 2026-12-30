// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { releaseMarkets, type ReleaseChoice, type ReleaseStore } from '@gamedevpl/contract';
import { useReleaseButtons } from './useReleaseButtons.js';

let root: Root;
const postMessage = vi.fn();
const port = { current: { postMessage } as unknown as MessagePort };
let report: (saved: boolean, stores?: string[]) => void;

function Controls({
  active = true,
  signedIn = true,
  markets,
  alertStore = 'appStore',
}: {
  active?: boolean;
  signedIn?: boolean;
  markets?: ReleaseStore[];
  alertStore?: ReleaseChoice;
}) {
  report = useReleaseButtons({ port, slug: 'sample-game', markets, active, signedIn, alertStore });
  return null;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn());
  postMessage.mockReset();
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
it('restores only registered markets and never forwards account data', async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ saved: ['appStore', 'unknown'], email: 'private@example.test' }));
  await act(async () => root.render(<Controls markets={releaseMarkets} />));
  expect(fetch).toHaveBeenCalledWith(
    '/api/me/games/sample-game/release-alerts',
    expect.objectContaining({ cache: 'no-store', credentials: 'include' }),
  );
  expect(postMessage).toHaveBeenCalledWith({
    type: 'release-state',
    saved: { appStore: true, googlePlay: false, tiktok: false, steam: false, epic: false },
  });
});
it('does not undo a confirmed cancellation if the initial read arrives late', async () => {
  let done!: (r: Response) => void;
  vi.mocked(fetch).mockReturnValue(
    new Promise((r) => {
      done = r;
    }),
  );
  await act(async () => root.render(<Controls markets={releaseMarkets} />));
  report(false);
  await act(async () => done(Response.json({ saved: ['appStore', 'steam'] })));
  expect(postMessage).toHaveBeenLastCalledWith({
    type: 'release-state',
    saved: expect.objectContaining({ appStore: false, steam: true }),
  });
});
it('restores guest choices only in this tab and clears them after cancellation or sign in', async () => {
  const guest = async (key: string) =>
    act(async () => root.render(<Controls markets={releaseMarkets} key={key} signedIn={false} />));
  await guest('a');
  report(true);
  await guest('b');
  expect(postMessage.mock.lastCall?.[0].saved.appStore).toBe(true);
  report(false);
  await guest('c');
  expect(postMessage.mock.lastCall?.[0].saved.appStore).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
  report(true);
  vi.mocked(fetch).mockResolvedValue(Response.json({ saved: [] }));
  await act(async () => root.render(<Controls markets={releaseMarkets} key="signed" />));
  await guest('d');
  expect(postMessage.mock.lastCall?.[0].saved.appStore).toBe(false);
});
it('skips previews and games without upcoming stores', async () => {
  await act(async () => root.render(<Controls markets={releaseMarkets} active={false} />));
  await act(async () => root.render(<Controls />));
  await act(async () => root.render(<Controls markets={[]} />));
  expect(fetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});
it('ignores a failed read and still allows a confirmed update', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('offline'));
  await act(async () => root.render(<Controls markets={releaseMarkets} />));
  expect(postMessage).not.toHaveBeenCalled();
  report(true);
  expect(postMessage).toHaveBeenCalledWith({ type: 'release-state', saved: { appStore: true } });
});
it('reports each store when one choice covers all of them', async () => {
  const markets: ReleaseStore[] = ['steam', 'epic'];
  const guest = (key: string) =>
    act(async () => root.render(<Controls key={key} markets={markets} signedIn={false} alertStore="all" />));
  await guest('a');
  report(false, ['epic']);
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'release-state', saved: { steam: false, epic: true } });
  report(true, ['steam', 'epic']);
  await guest('b');
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'release-state', saved: { steam: true, epic: true } });
  report(false, []);
  await guest('c');
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'release-state', saved: { steam: false, epic: false } });
});
