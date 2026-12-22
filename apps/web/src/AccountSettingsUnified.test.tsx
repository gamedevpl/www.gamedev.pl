// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { openAccountSettings, subscribeOpenAccountSettings } from './accountSettingsBus.js';

const profileApi = vi.hoisted(() => ({
  fetchMyProfile: vi.fn(),
  checkHandleAvailability: vi.fn(),
  claimHandle: vi.fn(),
  updateMyProfile: vi.fn(),
}));

const connectApi = vi.hoisted(() => ({
  getCreatorAgentKey: vi.fn(),
  mintCreatorAgentKey: vi.fn(),
  rotateCreatorAgentKey: vi.fn(),
  revokeCreatorAgentKey: vi.fn(),
  listOAuthGrants: vi.fn(),
  revokeOAuthGrant: vi.fn(),
}));

vi.mock('./creatorProfileApi.js', () => profileApi);
vi.mock('./surfaces/studio/connectApi.js', () => connectApi);
vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({
    deleteAccount: vi.fn(),
    refreshUser: vi.fn(async () => {}),
    user: { uid: 'g:1', name: 'Marek', handle: 'marek_dev' },
  }),
}));

const { AccountSettingsModal } = await import('./AccountSettingsModal.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function setInputValue(input: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Unified AccountSettingsModal profile & handle flows', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    connectApi.getCreatorAgentKey.mockResolvedValue({
      key: 'ck',
      keyGeneration: 1,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      fingerprint: '11111',
      authorizationHeader: 'Bearer ck',
      authorizationHeaderMasked: 'Bearer ····11111',
      revoked: false,
    });
    connectApi.listOAuthGrants.mockResolvedValue([]);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
    vi.useRealTimers();
  });

  it('blocks profile details until handle is claimed and shows gamedev.pl/<handle> without @', async () => {
    profileApi.fetchMyProfile.mockResolvedValue({
      handle: null,
      profileName: null,
      bio: '',
      avatarMode: 'letter',
      picture: null,
    });

    await act(async () => {
      root.render(createElement(AccountSettingsModal, { isOpen: true, onClose: vi.fn() }));
      await flush();
    });

    const card = document.body.querySelector('.account-settings-modal-card')!;
    expect(card.querySelector('[data-testid="settings-handle-blocked"]')).not.toBeNull();
    const claimBtn = card.querySelector<HTMLButtonElement>('[data-testid="settings-claim-handle-btn"]');
    expect(claimBtn?.textContent).toBe('Zajmij handle');
    expect(card.textContent).not.toContain('creatorProfile.claimAction');
    expect(card.querySelector('.creator-profile-preview-handle')).toBeNull();
    expect(card.querySelector('.creator-profile-preview-path')).toBeNull();
    expect(card.textContent).not.toContain('@you');
    expect(card.textContent).not.toContain('gamedev.pl/you');
    expect(card.textContent).toContain('gamedev.pl/');
    expect(card.textContent).not.toContain('gamedev.pl/@');
    expect(card.querySelector<HTMLFieldSetElement>('fieldset')?.disabled).toBe(true);

    await act(async () => {
      await i18n.changeLanguage('en');
      await flush();
    });
    expect(card.querySelector('[data-testid="settings-claim-handle-btn"]')?.textContent).toBe('Claim handle');
  });

  it('validates leading-letter format and runs separate Change handle confirmation + 30d cooldown', async () => {
    vi.useFakeTimers();
    profileApi.fetchMyProfile.mockResolvedValue({
      handle: 'marek_dev',
      profileName: 'Marek',
      bio: 'Tworzę gry',
      avatarMode: 'letter',
      picture: null,
    });
    profileApi.checkHandleAvailability.mockResolvedValue({ available: true });
    profileApi.claimHandle.mockResolvedValue({
      handle: 'marek_new',
      profileName: 'Marek',
      bio: 'Tworzę gry',
      avatarMode: 'letter',
      picture: null,
      handleChangedAt: new Date().toISOString(),
    });
    const onHandleChanged = vi.fn();

    await act(async () => {
      root.render(createElement(AccountSettingsModal, { isOpen: true, onClose: vi.fn(), onHandleChanged }));
      await flush();
    });

    const card = document.body.querySelector('.account-settings-modal-card')!;
    expect(card.querySelector('[data-testid="settings-profile-save-bar"]')).not.toBeNull();

    // Invalid format starting with digit shows format error immediately.
    const handleInput = card.querySelector<HTMLInputElement>('[data-testid="settings-handle-change-section"] input')!;
    await act(async () => {
      setInputValue(handleInput, '9bad');
      await flush();
    });
    expect(card.textContent).toContain('zaczynać się od litery');

    // Valid handle triggers debounced check and inline confirmation.
    await act(async () => {
      setInputValue(handleInput, 'marek_new');
      await vi.advanceTimersByTimeAsync(350);
      await flush();
    });
    expect(profileApi.checkHandleAvailability).toHaveBeenCalledWith('marek_new');

    const renameForm = card.querySelector<HTMLFormElement>('[data-testid="settings-handle-change-section"]')!;
    const submitBtn = renameForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => {
      submitBtn.click();
      await flush();
    });
    expect(card.querySelector('.settings-handle-confirm')?.textContent).toContain('30 dni');
    expect(card.querySelector('.settings-handle-confirm')?.textContent).toContain('gamedev.pl/marek_dev');

    const confirmBtn = card.querySelector<HTMLButtonElement>('.settings-handle-confirm button[type="submit"]')!;
    await act(async () => {
      confirmBtn.click();
      await flush();
    });
    expect(profileApi.claimHandle).toHaveBeenCalledWith('marek_new');
    expect(onHandleChanged).toHaveBeenCalledWith('marek_new');
  });

  it('shows 30-day cooldown block and hides Save changes bar outside Profile section', async () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    profileApi.fetchMyProfile.mockResolvedValue({
      handle: 'marek_dev',
      handleChangedAt: fiveDaysAgo,
      profileName: 'Marek',
      bio: '',
      avatarMode: 'letter',
      picture: null,
    });

    await act(async () => {
      root.render(createElement(AccountSettingsModal, { isOpen: true, onClose: vi.fn() }));
      await flush();
    });

    const card = document.body.querySelector('.account-settings-modal-card')!;
    expect(card.querySelector('[data-testid="settings-handle-cooldown"]')?.textContent).toContain('25');

    // Switch to Keys & CLI: Profile panel (and its Save bar) hides.
    const keysNav = card.querySelector<HTMLButtonElement>('[data-section="keys"]')!;
    await act(async () => {
      keysNav.click();
      await flush();
    });
    expect(card.querySelector<HTMLElement>('.account-settings-panel[data-section="profile"]')?.hidden).toBe(true);
    expect(card.querySelector<HTMLElement>('.account-settings-panel[data-section="keys"]')?.hidden).toBe(false);
  });

  it('closes on Escape and supports openAccountSettings(section) event bus', async () => {
    const onClose = vi.fn();
    profileApi.fetchMyProfile.mockResolvedValue({
      handle: 'marek_dev',
      profileName: 'Marek',
      bio: '',
      avatarMode: 'letter',
      picture: null,
    });

    await act(async () => {
      root.render(createElement(AccountSettingsModal, { isOpen: true, onClose }));
      await flush();
    });

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    const listener = vi.fn();
    const unsub = subscribeOpenAccountSettings(listener);
    openAccountSettings('keys');
    expect(listener).toHaveBeenCalledWith('keys');
    unsub();
  });

  it('traps Tab and Shift+Tab inside the nested Delete Account dialog and returns focus on cancel', async () => {
    profileApi.fetchMyProfile.mockResolvedValue({
      handle: 'marek_dev',
      profileName: 'Marek',
      bio: '',
      avatarMode: 'letter',
      picture: null,
    });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getClientRects')
      .mockReturnValue([{ width: 40, height: 20 }] as unknown as DOMRectList);

    try {
      await act(async () => {
        root.render(createElement(AccountSettingsModal, { isOpen: true, initialSection: 'account', onClose: vi.fn() }));
        await flush();
      });

      const deleteBtn = document.body.querySelector<HTMLButtonElement>('.creator-profile-delete-button')!;
      deleteBtn.focus();
      await act(async () => {
        deleteBtn.click();
        await flush();
      });

      const dialog = document.body.querySelector<HTMLElement>('.account-delete-dialog')!;
      const confirmInput = dialog.querySelector<HTMLInputElement>('input')!;
      const cancelBtn = dialog.querySelector<HTMLButtonElement>('.secondary-btn')!;
      expect(document.activeElement).toBe(confirmInput);

      // Shift+Tab from first item wraps to Cancel inside delete dialog.
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
      });
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(cancelBtn);

      // Tab from last item wraps back to confirmation input.
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).toBe(confirmInput);

      // Closing returns focus to the Delete Account trigger button.
      await act(async () => {
        cancelBtn.click();
        await flush();
      });
      expect(document.body.querySelector('.account-delete-dialog')).toBeNull();
      expect(document.activeElement).toBe(deleteBtn);
    } finally {
      rectSpy.mockRestore();
    }
  });
});
