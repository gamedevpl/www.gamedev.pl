// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n/index.js';
import { AccountIdentityCard } from './AccountIdentityCard.js';
import { resolveAccountProviders } from './accountProviders.js';
import type { User } from './AuthContext.js';

const mockUser = vi.hoisted(() => ({ current: null as User | null }));

vi.mock('./AuthContext.js', () => ({
  useAuth: () => ({ user: mockUser.current, logout: vi.fn(), deleteAccount: vi.fn(), refreshUser: vi.fn() }),
}));

describe('AccountIdentityCard (item 21)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('shows Google + linked Apple providers, verified email, handle, and operator role', async () => {
    mockUser.current = {
      uid: 'g:12345',
      email: 'grzegorz@gmail.com',
      emailVerified: true,
      name: 'Grzegorz',
      handle: 'gtanczyk',
      tier: 'trusted',
      admin: true,
      appleSub: 'apple-sub-99',
      createdAt: '2026-01-15T10:00:00.000Z',
    };
    expect(resolveAccountProviders(mockUser.current)).toEqual(['google', 'apple']);
    await act(async () => {
      root.render(createElement(AccountIdentityCard, { onOpenProfile: vi.fn() }));
    });
    const card = host.querySelector('[data-testid="account-identity-card"]');
    expect(card?.textContent).toContain('grzegorz@gmail.com');
    expect(card?.textContent).toContain('Google');
    expect(card?.textContent).toContain('Apple');
    expect(card?.textContent).toContain('@gtanczyk');
    expect(card?.textContent).toContain('Verified');
    expect(card?.textContent).toContain('Operator');
  });

  it('flags Apple Private Relay email and offers a link to claim missing handle', async () => {
    const appleUser: User = {
      uid: 'a:sub-42',
      email: 'xyz123@privaterelay.appleid.com',
      emailVerified: true,
      name: 'Ada',
      tier: 'standard',
    };
    mockUser.current = appleUser;
    expect(resolveAccountProviders(appleUser)).toEqual(['apple']);
    const onOpenProfile = vi.fn();
    await act(async () => {
      root.render(createElement(AccountIdentityCard, { onOpenProfile }));
    });
    const card = host.querySelector('[data-testid="account-identity-card"]');
    expect(card?.textContent).toContain('Apple');
    expect(card?.textContent).toContain('Private Relay');
    const claimBtn = card?.querySelector<HTMLButtonElement>('.link-btn');
    await act(async () => claimBtn?.click());
    expect(onOpenProfile).toHaveBeenCalledTimes(1);
  });

  it('recognises local dev accounts', () => {
    expect(resolveAccountProviders({ uid: 'dev:local', email: 'dev@localhost', tier: 'standard' })).toEqual(['dev']);
  });
});
