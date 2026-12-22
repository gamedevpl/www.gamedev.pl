// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { VisitSession, setVisitSessionForTesting, type VisitTelemetrySend } from '../../visitTelemetry.js';

const studioMocks = vi.hoisted(() => ({
  sealPreview: vi.fn(),
  getCreatorAgentKey: vi.fn(),
  listOAuthGrants: vi.fn(),
  fetchMyProfile: vi.fn(),
}));

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return { ...actual, sealPreview: studioMocks.sealPreview };
});
vi.mock('./connectApi.js', async () => {
  const actual = await vi.importActual<typeof import('./connectApi.js')>('./connectApi.js');
  return {
    ...actual,
    getCreatorAgentKey: studioMocks.getCreatorAgentKey,
    listOAuthGrants: studioMocks.listOAuthGrants,
  };
});
vi.mock('../../creatorProfileApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../creatorProfileApi.js')>('../../creatorProfileApi.js');
  return { ...actual, fetchMyProfile: studioMocks.fetchMyProfile };
});
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({ refreshUser: vi.fn(), deleteAccount: vi.fn(), user: { uid: 'g:test', handle: 'ada' } }),
}));
vi.mock('./StudioDetailsBuildProgress.js', () => ({ StudioDetailsBuildProgress: () => null }));
vi.mock('./StudioDetailsMedia.js', () => ({ StudioDetailsMedia: () => null }));
vi.mock('./StudioConnectGuide.js', () => ({ StudioConnectGuide: () => null }));
vi.mock('./StudioWorkspaceCheckoutPanel.js', () => ({ StudioWorkspaceCheckoutPanel: () => null }));
vi.mock('./StudioMembersPanel.js', () => ({ StudioMembersPanel: () => null }));
vi.mock('./StudioTransferPanel.js', () => ({ StudioTransferPanel: () => null }));
vi.mock('./StudioLandingPanel.js', () => ({ StudioLandingPanel: () => null }));
vi.mock('./StudioManageOverview.js', () => ({ StudioManageOverview: () => null }));

import { AccountSettingsModal } from '../../AccountSettingsModal.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';
import { StudioManagePanel, type StudioManageTab } from './StudioManagePanel.js';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

function startCapturedVisit() {
  const batches: Parameters<VisitTelemetrySend>[0][] = [];
  const send: VisitTelemetrySend = (body) => batches.push(body);
  const session = new VisitSession('visit-1', 0, send, () => 10);
  setVisitSessionForTesting(session);
  return {
    events() {
      session.flush();
      return batches.flatMap((batch) => batch.events);
    },
  };
}

describe('Studio and Settings telemetry hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('en');
    vi.clearAllMocks();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((node) => node.remove());
    setVisitSessionForTesting(null);
  });

  it('records Manage tab opens via studio_details_pane_opened', async () => {
    const visit = startCapturedVisit();
    const game: StudioShelfGame = {
      token: 'tok-pub',
      title: 'Airtime',
      slug: 'airtime',
      lastKnownStatus: 'published',
      createdAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
    };

    const renderTab = (activeTab: StudioManageTab) =>
      act(async () => {
        root.render(
          <StudioManagePanel
            game={game}
            health={null}
            days={7}
            healthDays={null}
            truncated={false}
            scorecard={null}
            activeTab={activeTab}
            onTabChange={vi.fn()}
            onDaysChange={vi.fn()}
            onOpenPlaytest={vi.fn()}
            onSwitchToPlatform={vi.fn(async () => {})}
            onPlay={vi.fn()}
            onDraftSharedChange={vi.fn()}
            onUnpublished={vi.fn()}
            onRemoved={vi.fn()}
          />,
        );
      });

    await renderTab('overview');
    await renderTab('versions');
    await renderTab('team');

    expect(visit.events()).toEqual([
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'overview' }),
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'build' }),
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'members' }),
    ]);
  });

  it('records history publish CTA click in StudioBuildHistory', async () => {
    const visit = startCapturedVisit();
    studioMocks.sealPreview.mockResolvedValue({ version: 'v4' });
    const status: SubmissionStatus = {
      status: 'in_review',
      slug: 'neon',
      jobId: 42,
      canSeal: true,
      recentBuilds: [
        { version: 'v3', createdAt: new Date().toISOString(), mode: 'preview', verdict: 'green', jobId: 42 },
      ],
    };

    await act(async () => {
      root.render(<StudioBuildHistory status={status} token="tok-1" />);
    });
    await act(async () => {
      (host.querySelector('.studio-build-history-summary') as HTMLButtonElement).click();
    });
    await act(async () => {
      (host.querySelector('.studio-build-action-btn.is-seal') as HTMLButtonElement).click();
      await flushMicrotasks();
    });

    expect(visit.events()).toEqual([expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'history' })]);
  });

  it('records settings_modal_opened and settings_section_opened only when open', async () => {
    studioMocks.getCreatorAgentKey.mockResolvedValue({
      key: 'ck',
      keyGeneration: 1,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      fingerprint: 'abcde',
      authorizationHeader: 'Authorization: Bearer ck',
      authorizationHeaderMasked: 'Authorization: Bearer ····abcde',
      revoked: false,
    });
    studioMocks.listOAuthGrants.mockResolvedValue([]);
    studioMocks.fetchMyProfile.mockResolvedValue({
      handle: 'ada',
      profileName: 'Ada',
      bio: '',
      avatarMode: 'letter' as const,
      picture: null,
    });

    const closedVisit = startCapturedVisit();
    await act(async () => {
      root.render(<AccountSettingsModal isOpen={false} onClose={vi.fn()} />);
      await flushMicrotasks();
    });
    expect(closedVisit.events()).toEqual([]);

    const openVisit = startCapturedVisit();
    await act(async () => {
      root.render(<AccountSettingsModal isOpen initialSection="profile" onClose={vi.fn()} />);
      await flushMicrotasks();
    });

    expect(openVisit.events()).toEqual([
      expect.objectContaining({ type: 'settings_modal_opened', modal: 'account_settings' }),
      expect.objectContaining({ type: 'settings_section_opened', section: 'profile' }),
    ]);
  });
});
