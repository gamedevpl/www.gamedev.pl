// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';

const auth = vi.hoisted(() => ({ user: { uid: 'g:me', admin: false } as { uid: string; admin: boolean } }));
vi.mock('./AuthContext.js', () => ({ useAuth: () => auth }));

const api = vi.hoisted(() => ({
  fetchNotificationPreferences: vi.fn(),
  updateNotificationPreferences: vi.fn(),
  onNotificationPreferencesChanged: vi.fn(() => () => {}),
}));
vi.mock('./notificationsApi.js', () => api);

const { NotificationSettingsPanel } = await import('./NotificationSettingsPanel.js');

const cell = { email: true, push: true };
const prefs = (over: Record<string, unknown> = {}) => ({
  digest: true,
  email: true,
  proposals: true,
  channels: {
    builds: cell,
    results: cell,
    selfBuilds: cell,
    collab: cell,
    follows: cell,
    opBuilds: cell,
    opOwn: cell,
    opQueue: cell,
  },
  ...over,
});

async function flush() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

describe('NotificationSettingsPanel', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    api.fetchNotificationPreferences.mockResolvedValue(prefs());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
    auth.user.admin = false;
  });

  it('hides operator rows from creators', async () => {
    await act(async () => {
      root.render(createElement(NotificationSettingsPanel));
      await flush();
    });
    const rows = [...container.querySelectorAll('tbody tr')].map((row) => row.getAttribute('data-group'));
    expect(rows).toEqual(['builds', 'results', 'selfBuilds', 'collab', 'follows']);
  });

  it('shows operator rows and saves one cell', async () => {
    auth.user.admin = true;
    const saved = prefs();
    saved.channels.builds = { email: false, push: true };
    api.updateNotificationPreferences.mockResolvedValue(saved);
    await act(async () => {
      root.render(createElement(NotificationSettingsPanel));
      await flush();
    });
    expect(container.querySelector('tr[data-group="opBuilds"]')).not.toBeNull();

    const box = container.querySelector<HTMLInputElement>('tr[data-group="builds"] td input')!;
    expect(box.checked).toBe(true);
    await act(async () => {
      box.click();
      await flush();
    });
    expect(api.updateNotificationPreferences).toHaveBeenCalledWith({ channels: { builds: { email: false } } });
    expect(container.querySelector<HTMLInputElement>('tr[data-group="builds"] td input')!.checked).toBe(false);
  });

  it('keeps operator email cells usable after a creator unsubscribe', async () => {
    auth.user.admin = true;
    api.fetchNotificationPreferences.mockResolvedValue(prefs({ email: false }));
    await act(async () => {
      root.render(createElement(NotificationSettingsPanel));
      await flush();
    });
    const emailCell = (group: string) =>
      container.querySelector<HTMLInputElement>(`tr[data-group="${group}"] td input`)!;
    expect(emailCell('builds').disabled).toBe(true);
    expect(emailCell('opBuilds').disabled).toBe(false);
  });

  it('shows no email switch for followed games', async () => {
    await act(async () => {
      root.render(createElement(NotificationSettingsPanel));
      await flush();
    });
    expect(container.querySelectorAll('tr[data-group="follows"] td input')).toHaveLength(1);
  });

  it('says so when a save fails', async () => {
    api.updateNotificationPreferences.mockRejectedValue(new Error('offline'));
    await act(async () => {
      root.render(createElement(NotificationSettingsPanel));
      await flush();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>('tr[data-group="builds"] td input')!.click();
      await flush();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not save');
  });
});
