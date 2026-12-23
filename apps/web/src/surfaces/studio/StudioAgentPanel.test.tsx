// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeOpenAccountSettings } from '../../accountSettingsBus.js';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { StudioAgentPanel } from './StudioAgentPanel.js';
import { canOpenAgentPanel, isAgentPanelOpen, manageTabItems, resolveManageTab } from './studioManageTabs.js';

vi.mock('./StudioConnectGuide.js', () => ({
  StudioConnectGuide: ({ token }: { token: string }) => createElement('div', { 'data-testid': 'guide' }, token),
}));
vi.mock('./StudioWorkspaceCheckoutPanel.js', () => ({
  StudioWorkspaceCheckoutPanel: () => createElement('div', { 'data-testid': 'checkout' }),
}));

const game = (over: Partial<StudioShelfGame> = {}): StudioShelfGame => ({
  token: 'job-1',
  title: 'Sky Dodge',
  createdAt: '2026-12-01T10:00:00.000Z',
  lastKnownStatus: 'building',
  slug: 'sky-dodge',
  ...over,
});

describe('own-agent panel in Build', () => {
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

  const render = async (shelf: StudioShelfGame, mediaToken = shelf.token) => {
    const onBackToChat = vi.fn();
    await act(async () =>
      root.render(
        createElement(StudioAgentPanel, {
          game: shelf,
          mediaToken,
          onSwitchToPlatform: vi.fn(async () => {}),
          onBackToChat,
        }),
      ),
    );
    return onBackToChat;
  };

  it('connects the open round, offers a checkout and links to account keys', async () => {
    const opened = vi.fn();
    const unsub = subscribeOpenAccountSettings(opened);
    await render(game());
    expect(host.querySelector('[data-testid="guide"]')?.textContent).toBe('job-1');
    expect(host.querySelector('[data-testid="checkout"]')).not.toBeNull();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[data-testid="studio-manage-keys-link"] button')?.click(),
    );
    expect(opened).toHaveBeenCalledWith('keys');
    unsub();
  });

  it('sends a published game without a round back to the chat, and follows a new round', async () => {
    const live = game({ lastKnownStatus: 'published' });
    const back = await render(live);
    expect(host.querySelector('[data-testid="guide"]')).toBeNull();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[data-testid="studio-manage-start-round"] button')?.click(),
    );
    expect(back).toHaveBeenCalled();
    await render(live, 'job-2');
    expect(host.querySelector('[data-testid="guide"]')?.textContent).toBe('job-2');
  });

  it('keeps the old Manage address working without a tab in Manage', () => {
    expect(isAgentPanelOpen('details', 'cli')).toBe(true);
    expect(isAgentPanelOpen('thread', 'cli')).toBe(false);
    expect(manageTabItems(game()).map((item) => item.id)).not.toContain('cli');
    expect(resolveManageTab(game(), 'cli')).toBe('overview');
    expect(canOpenAgentPanel(game({ lastKnownStatus: 'abandoned' }))).toBe(false);
  });
});
