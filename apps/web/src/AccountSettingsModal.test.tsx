// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';

const connectApi = vi.hoisted(() => ({
  getCreatorAgentKey: vi.fn(),
  mintCreatorAgentKey: vi.fn(),
  rotateCreatorAgentKey: vi.fn(),
  revokeCreatorAgentKey: vi.fn(),
  listOAuthGrants: vi.fn(),
  revokeOAuthGrant: vi.fn(),
}));

vi.mock('./surfaces/studio/connectApi.js', () => connectApi);

vi.mock('./creatorProfileApi.js', () => ({
  fetchMyProfile: vi.fn(async () => ({
    handle: 'ada',
    profileName: 'Ada',
    bio: '',
    avatarMode: 'letter',
    picture: null,
  })),
  checkHandleAvailability: vi.fn(async () => ({ available: true })),
  claimHandle: vi.fn(),
  updateMyProfile: vi.fn(),
}));
vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({ deleteAccount: vi.fn(), refreshUser: vi.fn(), user: { uid: 'g:test', handle: 'ada' } }),
}));

const { AccountSettingsModal } = await import('./AccountSettingsModal.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('AccountSettingsModal', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    connectApi.getCreatorAgentKey.mockResolvedValue({
      key: 'ck_live_secret',
      keyGeneration: 1,
      expiresAt: Math.floor(Date.now() / 1000) + 86400,
      fingerprint: '9a10e',
      authorizationHeader: 'Authorization: Bearer ck_live_secret',
      authorizationHeaderMasked: 'Authorization: Bearer ····9a10e',
      revoked: false,
    });
    connectApi.listOAuthGrants.mockResolvedValue([
      {
        grantId: 'grant-111111',
        clientId: 'chatgpt',
        clientLabel: 'chatgpt.com',
        createdAt: '2026-08-03T15:40:00.000Z',
        lastUsedAt: null,
      },
    ]);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((node) => node.remove());
    vi.clearAllMocks();
  });

  const open = (props: Partial<Parameters<typeof AccountSettingsModal>[0]> = {}) =>
    act(async () => {
      root.render(createElement(AccountSettingsModal, { isOpen: true, onClose: () => {}, ...props }));
      await flush();
    });
  const navItem = (section: string) =>
    document.body.querySelector<HTMLButtonElement>(`.account-settings-nav-item[data-section="${section}"]`);
  const panel = (section: string) =>
    document.body.querySelector<HTMLElement>(`.account-settings-panel[data-section="${section}"]`);

  it('offers the coding-agent key and connected agents in Keys & CLI', async () => {
    await open({ initialSection: 'keys' });
    const card = document.body.querySelector('.account-settings-modal-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('[data-testid="creator-key-masked"]')?.textContent).toBe(
      'Authorization: Bearer ····9a10e',
    );
    expect(card?.innerHTML).not.toContain('ck_live_secret');
    expect(card?.querySelectorAll('.studio-oauth-client-row')).toHaveLength(1);
    expect(card?.textContent).toContain('Connection 111111');
  });

  it('lists Profile, Notifications, Keys & CLI, Account and opens on Profile by default', async () => {
    await open();
    const order = [...document.body.querySelectorAll('.account-settings-nav-item')].map((el) =>
      el.getAttribute('data-section'),
    );
    expect(order).toEqual(['profile', 'notifications', 'keys', 'account']);
    expect(panel('profile')?.hidden).toBe(false);
  });

  it('switches to Account and keeps the mounted keys panel hidden', async () => {
    await open({ initialSection: 'keys' });
    await act(async () => {
      navItem('account')?.click();
      await flush();
    });
    expect(panel('keys')?.hidden).toBe(true);
    expect(panel('account')?.hidden).toBe(false);
    expect(panel('account')?.textContent).toContain('Schedule account deletion');
    expect(navItem('account')?.getAttribute('aria-current')).toBe('true');
    expect(navItem('keys')?.getAttribute('aria-current')).toBeNull();
  });

  it('does not refetch credentials when switching back to Keys & CLI', async () => {
    await open({ initialSection: 'keys' });
    expect(connectApi.getCreatorAgentKey).toHaveBeenCalledTimes(1);
    await act(async () => {
      navItem('account')?.click();
      await flush();
    });
    await act(async () => {
      navItem('keys')?.click();
      await flush();
    });
    expect(connectApi.getCreatorAgentKey).toHaveBeenCalledTimes(1);
    expect(connectApi.listOAuthGrants).toHaveBeenCalledTimes(1);
  });

  it('reopens on Profile even after closing on Account', async () => {
    await open();
    await act(async () => {
      navItem('account')?.click();
      await flush();
    });
    expect(panel('account')?.hidden).toBe(false);
    await open({ isOpen: false });
    await open({ isOpen: true });
    expect(panel('profile')?.hidden).toBe(false);
    expect(panel('account')?.hidden).toBe(true);
  });

  it('renders nothing — and asks for no credentials — while closed', async () => {
    await open({ isOpen: false });
    expect(document.body.querySelector('.account-settings-modal-card')).toBeNull();
    expect(connectApi.getCreatorAgentKey).not.toHaveBeenCalled();
    expect(connectApi.listOAuthGrants).not.toHaveBeenCalled();
  });
});
