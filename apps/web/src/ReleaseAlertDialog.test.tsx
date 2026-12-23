// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import ReleaseAlertDialog from './ReleaseAlertDialog.js';

let guest = false;
vi.mock('./AuthContext.js', () => ({ useAuth: () => ({ user: guest ? null : { uid: 'g:test' } }) }));
type FakeButton = { onCredential: (token: string) => void };
vi.mock('./GoogleSignInButton.js', () => ({
  GoogleSignInButton: ({ onCredential }: FakeButton) => (
    <button id="google" onClick={() => onCredential('google-token')}>
      Google
    </button>
  ),
}));
vi.mock('./AppleSignInButton.js', () => ({
  AppleSignInButton: ({ onCredential }: FakeButton) => (
    <button id="apple" onClick={() => onCredential('apple-token')}>
      Apple
    </button>
  ),
}));
const requestPush = vi.fn();
vi.mock('./pushApi.js', () => ({
  pushPermission: () => 'default',
  requestBrowserPush: (key: string) => requestPush(key),
}));

let root: Root;
let container: HTMLDivElement;
let saved = false;
let canEmail = true;
const close = vi.fn();
const calls: Array<Record<string, unknown>> = [];
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await i18n.changeLanguage('en');
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  guest = false;
  saved = false;
  canEmail = true;
  close.mockClear();
  calls.length = 0;
  requestPush.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      expect(url).toBe('/api/auth/release-alert');
      const body = JSON.parse(String(options.body));
      calls.push(body);
      if (body.action !== 'status') saved = body.action === 'subscribe';
      return { ok: true, json: async () => ({ saved, canEmail, vapidKey: 'vapid' }) };
    }),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  container.remove();
  vi.unstubAllGlobals();
});
async function render(preview = false) {
  await act(async () =>
    root.render(
      <ReleaseAlertDialog slug="cozycraft" title="Cozycraft" market="steam" preview={preview} close={close} />,
    ),
  );
}
async function click(selector: string) {
  await act(async () => container.querySelector<HTMLElement>(selector)!.click());
}
describe('release alert dialog', () => {
  it('keeps preview read-only even with a session', async () => {
    await render(true);
    expect(calls).toHaveLength(0);
    expect(container.querySelector('.release-confirm')).toBeNull();
    await click('button');
    expect(close).toHaveBeenCalledWith(undefined);
  });
  it.each(['google', 'apple'])('waits for explicit confirmation after %s verification', async (provider) => {
    guest = true;
    await render();
    expect(calls).toHaveLength(0);
    await click('#' + provider);
    const proof = { provider, idToken: provider + '-token' };
    expect(calls).toEqual([{ slug: 'cozycraft', store: 'steam', action: 'status', locale: 'en', proof }]);
    await click('.release-confirm');
    expect(calls[1]).toMatchObject({ proof, action: 'subscribe', email: true });
    expect(requestPush).not.toHaveBeenCalled();
    await click('button');
    expect(close).toHaveBeenCalledWith(true);
  });
  it('keeps email on push refusal and makes that explicit', async () => {
    await render();
    requestPush.mockResolvedValue(null);
    await click('label:last-child input');
    expect(requestPush).not.toHaveBeenCalled();
    await click('.release-confirm');
    expect(requestPush).toHaveBeenCalledWith('vapid');
    expect(calls[1]).toMatchObject({ action: 'subscribe', email: true });
    expect(calls[1]).not.toHaveProperty('push');
    expect(container.textContent).toContain(i18n.t('release.emailOnly'));
  });
  it('does not silently sign up for email after a push-only failure', async () => {
    canEmail = false;
    await render();
    expect(container.querySelector<HTMLButtonElement>('.release-confirm')?.disabled).toBe(true);
    await click('input');
    requestPush.mockRejectedValue(Error('denied'));
    await click('.release-confirm');
    expect(calls).toHaveLength(1);
    expect(container.querySelector('[role=alert]')?.textContent).toBe(i18n.t('release.pushError'));
  });
  it('uses the browser subscription for this release only', async () => {
    await render();
    const subscription = { endpoint: 'https://example.test/a' };
    requestPush.mockResolvedValue({ toJSON: () => subscription });
    await click('input');
    await click('label:last-child input');
    await click('.release-confirm');
    expect(calls[1]).toEqual({
      slug: 'cozycraft',
      store: 'steam',
      locale: 'en',
      action: 'subscribe',
      email: false,
      push: subscription,
    });
  });
  it('restores the saved state even if the visitor dismisses the dialog unchanged', async () => {
    saved = true;
    const report = vi.fn();
    await act(async () =>
      root.render(
        <ReleaseAlertDialog
          slug="cozycraft"
          title="Cozycraft"
          market="appStore"
          preview={false}
          close={close}
          onSavedChange={report}
        />,
      ),
    );
    expect(report).toHaveBeenCalledWith(true, undefined);
    await click('button');
    expect(close).toHaveBeenCalledWith(true);
    expect(calls).toHaveLength(1);
  });
  it('lets an existing subscriber cancel without a permission prompt', async () => {
    saved = true;
    await render();
    await click('.release-confirm');
    expect(calls[1]?.action).toBe('cancel');
    expect(requestPush).not.toHaveBeenCalled();
    await click('button');
    expect(close).toHaveBeenCalledWith(false);
  });
  it('names the upcoming stores and reports the saved ones for the common choice', async () => {
    const report = vi.fn();
    vi.mocked(fetch).mockImplementation(async (_url, options) => {
      const { action, store } = JSON.parse(String(options?.body));
      expect(store).toBe('all');
      const stores = action === 'status' ? ['epic'] : ['steam', 'epic'];
      return Response.json({ saved: action === 'subscribe', stores, canEmail: true, vapidKey: null });
    });
    await act(async () =>
      root.render(
        <ReleaseAlertDialog
          slug="cozycraft"
          title="Cozycraft"
          market="all"
          upcoming={['steam', 'epic']}
          preview={false}
          close={close}
          onSavedChange={report}
        />,
      ),
    );
    expect(container.querySelector('.release-stores')?.textContent).toBe('Steam · Epic Games Store');
    expect(report).toHaveBeenLastCalledWith(false, ['epic']);
    await click('.release-confirm');
    expect(report).toHaveBeenLastCalledWith(true, ['steam', 'epic']);
    expect(container.textContent).toContain(i18n.t('release.all.saved'));
  });
});
