// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import { VisitSession, setVisitSessionForTesting, type VisitTelemetrySend } from '../../visitTelemetry.js';
import type { EditorDefinition, StudioGame } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';

const studioMocks = vi.hoisted(() => ({
  fetchGameEditor: vi.fn(),
  putEditorDraft: vi.fn(),
  publishEditorContent: vi.fn(),
  sealPreview: vi.fn(),
  listMySubmissions: vi.fn(),
  getSubmissionStatus: vi.fn(),
  fetchCodeSurfaceSources: vi.fn(),
  deliverCodeSurface: vi.fn(),
  getCreatorAgentKey: vi.fn(),
  listOAuthGrants: vi.fn(),
  fetchMyProfile: vi.fn(),
}));

vi.mock('../../studioApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return {
    ...actual,
    fetchGameEditor: studioMocks.fetchGameEditor,
    putEditorDraft: studioMocks.putEditorDraft,
    publishEditorContent: studioMocks.publishEditorContent,
  };
});

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return {
    ...actual,
    sealPreview: studioMocks.sealPreview,
    listMySubmissions: studioMocks.listMySubmissions,
    getSubmissionStatus: studioMocks.getSubmissionStatus,
  };
});

vi.mock('./codeSurfaceApi.js', async () => {
  const actual = await vi.importActual<typeof import('./codeSurfaceApi.js')>('./codeSurfaceApi.js');
  return {
    ...actual,
    fetchCodeSurfaceSources: studioMocks.fetchCodeSurfaceSources,
    deliverCodeSurface: studioMocks.deliverCodeSurface,
  };
});

vi.mock('./CodeMirrorEditor.js', () => ({
  default: (props: { value: string; onChange: (value: string) => void }) =>
    createElement('textarea', {
      className: 'code-surface-editor',
      value: props.value,
      onChange: (event: { target: { value: string } }) => props.onChange(event.target.value),
    }),
}));

vi.mock('./webmcp.js', async () => {
  const actual = await vi.importActual<typeof import('./webmcp.js')>('./webmcp.js');
  return { ...actual, registerCodeSurfaceWebMcpTools: vi.fn(() => () => {}) };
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

import { AccountSettingsModal } from '../../AccountSettingsModal.js';
import { EditProfileModal } from '../../EditProfileModal.js';
import { StudioCreatorProfileProvider } from '../../studioCreatorProfile.js';
import { CodeSurface } from './CodeSurface.js';
import { EditorPanel } from './EditorPanel.js';
import { StudioBuildHistory } from './StudioBuildHistory.js';
import { DetailsPanel, type DetailsPaneId } from './StudioDetailsPanel.js';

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

describe('Studio and Settings PR 0 baseline telemetry hooks', () => {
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
    vi.useRealTimers();
  });

  it('records DetailsPanel opens, pane switches, and unavailable-pane fallbacks', async () => {
    const visit = startCapturedVisit();
    const game: StudioShelfGame = {
      token: 'tok-pub',
      title: 'Airtime',
      slug: 'airtime',
      lastKnownStatus: 'published',
      createdAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
    };

    const renderPane = (pane: DetailsPaneId) =>
      act(async () => {
        root.render(
          <DetailsPanel
            game={game}
            health={null}
            days={7}
            healthDays={null}
            truncated={false}
            scorecard={null}
            pane={pane}
            onPaneChange={vi.fn()}
            onClose={vi.fn()}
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

    await renderPane('overview');
    await renderPane('build');
    await renderPane('landing');

    expect(visit.events()).toEqual([
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'overview' }),
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'build' }),
      expect.objectContaining({ type: 'studio_details_pane_opened', pane: 'landing' }),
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

  it('records editor publish CTA click without firing on automatic not_sealed retries', async () => {
    vi.useFakeTimers();
    const visit = startCapturedVisit();
    const definition: EditorDefinition = {
      version: 1,
      params: { width: { type: 'int', min: 80, max: 200, label: { en: 'Width', pl: 'Szerokość' }, default: 140 } },
      content: {},
    };
    const game: StudioGame = {
      token: 'tok-e',
      title: 'Hopper',
      createdAt: '2026-08-07T00:00:00.000Z',
      lastKnownStatus: 'published',
      slug: 'hopper',
    };
    studioMocks.fetchGameEditor.mockResolvedValue({ definition, content: { params: { width: 140 } }, draft: null });
    const notSealed = Object.assign(new Error('Waiting on active build'), { status: 409, code: 'not_sealed' });
    studioMocks.publishEditorContent
      .mockRejectedValueOnce(notSealed)
      .mockResolvedValueOnce({ version: 'v2', jobId: 99 });
    studioMocks.listMySubmissions.mockResolvedValue([{ token: 'tok-e', slug: 'hopper' }]);
    studioMocks.getSubmissionStatus.mockResolvedValue({
      status: 'in_review',
      slug: 'hopper',
      recentBuilds: [{ version: 'v1', createdAt: '2026-08-07T00:00:00.000Z', mode: 'publish', verdict: 'green' }],
    });

    await act(async () => {
      root.render(<EditorPanel game={game} onOpenPlaytest={vi.fn()} onBack={vi.fn()} />);
      await flushMicrotasks();
    });

    const publishBtn = host.querySelector('.editor-panel-actions button.is-primary') as HTMLButtonElement;
    await act(async () => {
      publishBtn.click();
      await flushMicrotasks();
    });

    expect(visit.events()).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'editor' })]),
    );

    // Swap to a fresh visit before the automatic poll retries publishNow().
    const retryVisit = startCapturedVisit();
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
      await flushMicrotasks();
    });

    const retryClicks = retryVisit.events().filter((event) => event.type === 'studio_publish_cta_clicked');
    expect(retryClicks).toEqual([]);
  });

  it('records code publish CTA click from CodeSurface footer button', async () => {
    const visit = startCapturedVisit();
    studioMocks.fetchCodeSurfaceSources.mockResolvedValue({
      slug: 'sky-dodge',
      version: 'v1',
      readOnly: false,
      deleted: [],
      staged: { totalBytes: 30, maxBytes: 1_000_000, maxFiles: 60, updatedAt: '2026-08-07T00:00:00.000Z' },
      files: [
        {
          path: 'game.ts',
          content: 'export const boot = () => 1;',
          base: 'export const boot = () => 0;',
          stagedBy: 'owner',
        },
      ],
    });
    studioMocks.deliverCodeSurface.mockResolvedValue({ accepted: true, version: 'v2', mode: 'publish' });

    await act(async () => {
      root.render(<CodeSurface slug="sky-dodge" onBack={vi.fn()} />);
      await flushMicrotasks();
    });

    const deliverBtn = host.querySelector('.code-surface-deliver-btn') as HTMLButtonElement;
    await act(async () => {
      deliverBtn.click();
      await flushMicrotasks();
    });

    expect(visit.events()).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'code' })]),
    );
  });

  it('records settings_modal_opened for AccountSettingsModal and EditProfileModal only when open', async () => {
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
      profile: {
        handle: 'ada',
        profileName: 'Ada',
        bio: '',
        avatarUrl: null,
        profileCreatedAt: '2026-08-01T00:00:00Z',
      },
      publishReady: true,
      handle: 'ada',
      profileName: 'Ada',
      bio: '',
      avatarMode: 'letter' as const,
      picture: null,
    });

    const closedVisit = startCapturedVisit();
    await act(async () => {
      root.render(
        <StudioCreatorProfileProvider>
          <AccountSettingsModal isOpen={false} onClose={vi.fn()} />
          <EditProfileModal isOpen={false} onClose={vi.fn()} />
        </StudioCreatorProfileProvider>,
      );
      await flushMicrotasks();
    });
    expect(closedVisit.events()).toEqual([]);

    const openVisit = startCapturedVisit();
    await act(async () => {
      root.render(
        <StudioCreatorProfileProvider>
          <AccountSettingsModal isOpen onClose={vi.fn()} />
          <EditProfileModal isOpen onClose={vi.fn()} />
        </StudioCreatorProfileProvider>,
      );
      await flushMicrotasks();
    });

    expect(openVisit.events()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'settings_modal_opened', modal: 'account_settings' }),
        expect.objectContaining({ type: 'settings_section_opened', section: 'profile' }),
        expect.objectContaining({ type: 'settings_modal_opened', modal: 'edit_profile' }),
      ]),
    );
  });
});
