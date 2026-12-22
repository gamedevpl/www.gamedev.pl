// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { GameHealth } from '../../healthApi.js';
import type { StudioScorecard } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import { subscribeOpenAccountSettings } from '../../accountSettingsBus.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';

vi.mock('./StudioMembersPanel.js', () => ({
  StudioMembersPanel: () => createElement('div', { 'data-testid': 'mock-members' }, 'Members'),
}));
vi.mock('./StudioTransferPanel.js', () => ({
  StudioTransferPanel: () => createElement('div', { 'data-testid': 'mock-transfer' }, 'Transfer'),
}));
vi.mock('./StudioWorkspaceCheckoutPanel.js', () => ({
  StudioWorkspaceCheckoutPanel: () => createElement('div', { 'data-testid': 'mock-checkout' }, 'Checkout'),
}));
vi.mock('./StudioSuggestions.js', () => ({
  SuggestedImprovements: () => createElement('div', { 'data-testid': 'mock-improvements' }, 'Improvements'),
}));
vi.mock('./AutonomySetting.js', () => ({
  AutonomySetting: () => createElement('div', { 'data-testid': 'mock-autonomy' }, 'Autonomy'),
}));
vi.mock('./DreamsSetting.js', () => ({
  DreamsSetting: () => createElement('div', { 'data-testid': 'mock-dreams' }, 'Dreams'),
}));
vi.mock('../../ContributionsSetting.js', () => ({
  ContributionsSetting: () => createElement('div', { 'data-testid': 'mock-contrib' }, 'Contrib'),
}));
vi.mock('../review/ProposalReviewPanel.js', () => ({
  ProposalReviewPanel: () => createElement('div', { 'data-testid': 'mock-proposals' }, 'Proposals'),
}));
vi.mock('./StudioRemovalActions.js', () => ({
  StudioRemovalActions: () => createElement('div', { 'data-testid': 'mock-removal' }, 'Removal'),
}));

function sampleGame(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    lastKnownStatus: 'published',
    publishedVersion: '20261220-3fa9c1',
    createdAt: '2026-12-20T00:00:00.000Z',
    publishedAt: '2026-12-20T01:00:00.000Z',
    ...overrides,
  };
}

function sampleHealth(overrides: Partial<GameHealth> = {}): GameHealth {
  return {
    slug: 'biplane-skirmish',
    sessions: 100,
    bounces: 5,
    closes: 95,
    medianPlaySeconds: 125,
    totalPlaySeconds: 12500,
    errors: 0,
    errorSamples: [],
    aliveTicks: 500,
    stalledTicks: 0,
    stallRate: 0,
    medianFps: 59,
    resumeTicksIgnored: 0,
    outcomes: { won: 40, lost: 34, quit: 10 },
    sessionsWithEnding: 84,
    finishRate: 0.84,
    zoneAdmitted: 0,
    zoneJoined: 0,
    zoneJoinRate: null,
    winRate: 0.54,
    medianBestScore: 1200,
    progressLabels: [],
    gfxBackends: { canvas2d: 100, webgl: 0, webgl3d: 0 },
    ...overrides,
  };
}

const scorecard: StudioScorecard = {
  slug: 'biplane-skirmish',
  windowDays: 28,
  computedAt: '2026-12-21T00:00:00.000Z',
  votes: { up: 10, down: 2 },
  feedbackCount: 4,
  untrustedThemes: [],
  truncated: false,
};

describe('StudioManagePanel 5-tab view, finishRate & Editor permissions', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const renderPanel = async (
    game: StudioShelfGame,
    activeTab: StudioManageTab = 'overview',
    health: GameHealth | null = sampleHealth(),
    extra: Partial<Parameters<typeof StudioManagePanel>[0]> = {},
  ) => {
    const onTabChange = vi.fn();
    await act(async () => {
      root.render(
        createElement(StudioManagePanel, {
          game,
          health,
          days: 7,
          healthDays: null,
          truncated: false,
          scorecard,
          activeTab,
          onTabChange,
          onDaysChange: vi.fn(),
          onOpenPlaytest: vi.fn(),
          onSwitchToPlatform: vi.fn(async () => {}),
          onPlay: vi.fn(),
          onDraftSharedChange: vi.fn(),
          onUnpublished: vi.fn(),
          onRemoved: vi.fn(),
          ...extra,
        }),
      );
    });
    return { onTabChange };
  };

  it('renders 7 labeled tabs including Stats, finishRate 84%, 28-day reactions window, and #tag', async () => {
    await renderPanel(sampleGame(), 'overview');

    const tabs = [...host.querySelectorAll('[role="tab"]')].map((el) => el.textContent);
    expect(tabs).toEqual([
      'Przegląd',
      'Statystyki',
      'Wersje i media',
      'Strona gry i sklepy',
      'CLI i agent',
      'Zespół i własność',
      'Ustawienia gry',
    ]);
    expect(host.querySelector('[data-testid="studio-manage-finish-rate"] .studio-manage-kpi-val')?.textContent).toBe(
      '84%',
    );
    expect(host.textContent).toContain('Sesje z końcem rundy');
    expect(host.querySelector('[data-testid="studio-manage-reactions"]')?.textContent).toContain('28 dni');
    expect(host.textContent).toContain('#3fa9c1');
    expect(host.querySelector('[data-testid="mock-improvements"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="mock-autonomy"]')).toBeNull();
    expect(host.querySelector('[data-testid="mock-removal"]')).toBeNull();

    await renderPanel(sampleGame(), 'settings');
    expect(host.querySelector('[data-testid="studio-manage-pane-settings"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="mock-autonomy"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="mock-removal"]')).not.toBeNull();
  });

  it('shows dash and no-round-end label instead of 0% when game emits no ending events', async () => {
    await renderPanel(
      sampleGame(),
      'overview',
      sampleHealth({ finishRate: 0, outcomes: { won: 0, lost: 0, quit: 0 } }),
    );
    expect(host.querySelector('[data-testid="studio-manage-finish-rate"] .studio-manage-kpi-val')?.textContent).toBe(
      '—',
    );
    expect(host.textContent).toContain('Brak zdarzeń końca rundy');
    expect(host.textContent).not.toContain('0%');
  });

  it('keeps draft sharing in Settings, where phones can reach it', async () => {
    const draft = sampleGame({ lastKnownStatus: 'in_review', publishedAt: undefined, draftShared: true });
    await renderPanel(draft, 'settings');
    const share = host.querySelector('[data-testid="studio-manage-share"]');
    expect(share?.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('enforces Editor role visibility and hides owner-only controls', async () => {
    await renderPanel(sampleGame({ viewerRole: 'editor' }), 'overview');
    const teamTab = host.querySelector('[data-testid="studio-manage-tab-team"]');
    expect(teamTab?.textContent).toBe('Członkowie');
    expect(host.querySelector('[data-testid="studio-manage-editor-notice"]')?.textContent).toContain(
      'Publikuje właściciel',
    );
    expect(host.querySelector('[data-testid="mock-improvements"]')).toBeNull();
    expect(host.querySelector('[data-testid="mock-autonomy"]')).toBeNull();
    expect(host.querySelector('[data-testid="mock-removal"]')).toBeNull();

    await renderPanel(sampleGame({ viewerRole: 'editor' }), 'settings');
    expect(host.querySelector('[data-testid="studio-manage-tab-settings"]')).toBeNull();
    expect(host.querySelector('[data-testid="studio-manage-pane-overview"]')).not.toBeNull();

    // Transfer panel is hidden on Team tab for editors.
    await renderPanel(sampleGame({ viewerRole: 'editor' }), 'team');
    expect(host.querySelector('[data-testid="mock-members"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="mock-transfer"]')).toBeNull();
  });

  it('opens Settings Keys & CLI from CLI tab and shows old-preview banner in Versions', async () => {
    const opened = vi.fn();
    const unsub = subscribeOpenAccountSettings(opened);
    await renderPanel(sampleGame(), 'cli');
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-manage-keys-link"] button')?.click();
    });
    expect(opened).toHaveBeenCalledWith('keys');
    unsub();

    const onSelectPreviewVersion = vi.fn();
    await renderPanel(sampleGame(), 'versions', sampleHealth(), {
      activePreviewVersion: '20261210-abc123',
      onSelectPreviewVersion,
    });
    expect(host.querySelector('.studio-manage-old-preview-banner')?.textContent).toContain('#abc123');
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.studio-manage-old-preview-banner button')?.click();
    });
    expect(onSelectPreviewVersion).toHaveBeenCalledWith(null);
  });

  it('replaces Submit button with Owner publishes text for editors in StudioBuildHistory', async () => {
    await act(async () => {
      root.render(
        createElement(StudioBuildHistory, {
          token: 'tok-1',
          isOwner: false,
          status: {
            status: 'in_review',
            slug: 'biplane-skirmish',
            jobId: 12,
            canSeal: true,
            recentBuilds: [
              {
                version: '20261221-7b2d8e',
                createdAt: '2026-12-21T00:00:00Z',
                mode: 'preview',
                verdict: 'green',
                jobId: 12,
              },
            ],
          },
        }),
      );
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('.studio-build-history-summary')?.click();
    });
    expect(host.querySelector('.studio-build-action-btn.is-seal')).toBeNull();
    expect(host.textContent).toContain('Publikuje właściciel');
  });
});
