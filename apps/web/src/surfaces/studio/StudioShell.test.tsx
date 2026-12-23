// @vitest-environment jsdom

import { act, createElement, useEffect, type MutableRefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { VisitSession, setVisitSessionForTesting, type VisitTelemetrySend } from '../../visitTelemetry.js';
import { CodeSurfaceAgentRecovery } from './CodeSurfaceAgentRecovery.js';
import { deriveStudioPublishSnapshot } from './studioPublishState.js';
import type { StudioEditHandle } from './studioEditHandle.js';

const mockSealPreview = vi.hoisted(() => vi.fn());
const mockAbandonSubmission = vi.hoisted(() => vi.fn());
const mockEditHandle = vi.hoisted(() => ({
  flushBeforeLeave: vi.fn<() => Promise<'ok' | 'error' | 'conflict'>>(),
  publish: vi.fn<() => Promise<{ ok: true } | { ok: false; error: string }>>(),
  canPublish: vi.fn<() => boolean>(),
  reloadLatest: vi.fn<() => Promise<void>>(),
  forceKeepMine: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return { ...actual, sealPreview: mockSealPreview, abandonSubmission: mockAbandonSubmission };
});
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn() }));
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({
    user: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev' },
    signOut: vi.fn(),
  }),
}));
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('./EditorPanel.js', () => ({
  EditorPanel: ({
    editHandleRef,
    onCanPublishChange,
  }: {
    editHandleRef?: MutableRefObject<StudioEditHandle | null>;
    onCanPublishChange?: (can: boolean) => void;
  }) => {
    useEffect(() => {
      onCanPublishChange?.(mockEditHandle.canPublish());
      if (!editHandleRef) return;
      editHandleRef.current = {
        flushBeforeLeave: mockEditHandle.flushBeforeLeave,
        publish: mockEditHandle.publish,
        canPublish: mockEditHandle.canPublish,
        reloadLatest: mockEditHandle.reloadLatest,
        forceKeepMine: mockEditHandle.forceKeepMine,
      };
      return () => {
        editHandleRef.current = null;
        onCanPublishChange?.(false);
      };
    }, [editHandleRef, onCanPublishChange]);
    return createElement('div', { 'data-testid': 'mock-editor' });
  },
}));
vi.mock('./CodeSurface.js', () => ({
  CodeSurface: ({
    editHandleRef,
    onCanPublishChange,
  }: {
    editHandleRef?: MutableRefObject<StudioEditHandle | null>;
    onCanPublishChange?: (can: boolean) => void;
  }) => {
    useEffect(() => {
      onCanPublishChange?.(mockEditHandle.canPublish());
      if (!editHandleRef) return;
      editHandleRef.current = {
        flushBeforeLeave: mockEditHandle.flushBeforeLeave,
        publish: mockEditHandle.publish,
        canPublish: mockEditHandle.canPublish,
        reloadLatest: mockEditHandle.reloadLatest,
        forceKeepMine: mockEditHandle.forceKeepMine,
      };
      return () => {
        editHandleRef.current = null;
        onCanPublishChange?.(false);
      };
    }, [editHandleRef, onCanPublishChange]);
    return createElement('div', { 'data-testid': 'mock-code' });
  },
}));

const { StudioShell } = await import('./StudioShell.js');

function gameFixture(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    lastKnownStatus: 'in_review',
    editable: true,
    codeSurface: true,
    publishedVersion: '20261220-3fa9c1',
    createdAt: '2026-12-20T00:00:00Z',
    publishedAt: '2026-12-20T01:00:00Z',
    ...overrides,
  };
}

function startCapturedVisit() {
  const batches: Parameters<VisitTelemetrySend>[0][] = [];
  const session = new VisitSession(
    'v3-visit',
    0,
    (body) => batches.push(body),
    () => 10,
  );
  setVisitSessionForTesting(session);
  return () => {
    session.flush();
    return batches.flatMap((b) => b.events);
  };
}

describe('deriveStudioPublishSnapshot & studioTabs rules', () => {
  it('derives the publishing states, keeps Play public active during builds, and handles self-agent red gate', () => {
    const baseGame = gameFixture();

    // 1. A missing handle blocks publishing without hiding the state.
    const noHandle = deriveStudioPublishSnapshot({
      game: baseGame,
      status: { status: 'in_review', slug: 'biplane-skirmish', canSeal: true },
      userHandle: null,
      mode: 'build',
    });
    expect(noHandle.needsHandle).toBe(true);
    expect(noHandle.canSubmitPreview).toBe(false);
    expect(noHandle.canPlayPublic).toBe(true);

    // 2. Green preview ready to submit.
    const greenPreview = deriveStudioPublishSnapshot({
      game: gameFixture({ live: false, lastKnownStatus: 'in_review', publishedVersion: undefined }),
      status: {
        status: 'in_review',
        slug: 'biplane-skirmish',
        canSeal: true,
        recentBuilds: [{ version: '20261221-7b2d8e', createdAt: 'now', mode: 'preview', verdict: 'green' }],
      },
      userHandle: 'marek',
      mode: 'build',
    });
    expect(greenPreview.kind).toBe('preview_green');
    expect(greenPreview.draftTag).toBe('#7b2d8e');
    expect(greenPreview.canSubmitPreview).toBe(true);

    // 3. Full gate running.
    const gateRunning = deriveStudioPublishSnapshot({
      game: baseGame,
      status: {
        status: 'building',
        slug: 'biplane-skirmish',
        gateProgress: { lane: 'publish', stage: 'smoke', index: 2, total: 4, at: '2026-12-21T00:00:00Z' },
      },
      userHandle: 'marek',
      mode: 'build',
    });
    expect(gateRunning.kind).toBe('full_gate_running');
    expect(gateRunning.canPlayPublic).toBe(true);

    // 4. Awaiting operator.
    const awaiting = deriveStudioPublishSnapshot({
      game: gameFixture({ live: false, lastKnownStatus: 'in_review' }),
      status: {
        status: 'in_review',
        slug: 'biplane-skirmish',
        recentBuilds: [{ version: '20261221-11aa22', createdAt: 'now', mode: 'publish', verdict: 'green' }],
      },
      userHandle: 'marek',
      mode: 'build',
    });
    expect(awaiting.kind).toBe('awaiting_operator');

    // 5. Publishing.
    expect(
      deriveStudioPublishSnapshot({
        game: baseGame,
        status: { status: 'publishing', slug: 'biplane-skirmish' },
        userHandle: 'marek',
        mode: 'build',
      }).kind,
    ).toBe('publishing');

    // 6. Live catalog + new build in progress simultaneously.
    const dual = deriveStudioPublishSnapshot({
      game: baseGame,
      status: { status: 'building', slug: 'biplane-skirmish' },
      userHandle: 'marek',
      mode: 'build',
    });
    expect(dual.kind).toBe('live_and_draft');
    expect(dual.canPlayPublic).toBe(true);
    expect(dual.abandonVariant).toBe('abandon_keep_live');

    // 7. Self-agent connected + red gate; quiet switch still allowed.
    const selfRed = deriveStudioPublishSnapshot({
      game: baseGame,
      status: {
        status: 'needs_changes',
        builder: 'self',
        lastAgentSignalAt: '2026-12-21T00:00:00Z',
        stall: 'quiet',
        recentBuilds: [{ version: '20261221-dead00', createdAt: 'now', mode: 'preview', verdict: 'red' }],
      },
      userHandle: 'marek',
      mode: 'build',
    });
    expect(selfRed.kind).toBe('live_and_draft');
    expect(selfRed.tone).toBe('warning');
    expect(selfRed.selfAgentState).toBe('connected_gate_red');
    expect(selfRed.canSwitchSelfToPlatform).toBe(true);
    expect(
      deriveStudioPublishSnapshot({
        game: gameFixture({ live: false, lastKnownStatus: 'needs_changes' }),
        status: {
          status: 'needs_changes',
          recentBuilds: [{ version: '20261221-dead00', createdAt: 'now', mode: 'preview', verdict: 'red' }],
        },
        userHandle: 'marek',
        mode: 'build',
      }).kind,
    ).toBe('needs_changes');

    // 8. Unslugged game abandon variant vs pre-publish slugged trash variant.
    expect(
      deriveStudioPublishSnapshot({
        game: gameFixture({ slug: undefined, live: false, lastKnownStatus: 'building' }),
        status: { status: 'building' },
        userHandle: 'marek',
        mode: 'build',
      }).abandonVariant,
    ).toBe('abandon_unslugged');
    expect(
      deriveStudioPublishSnapshot({
        game: gameFixture({ live: false, lastKnownStatus: 'building' }),
        status: { status: 'building', slug: 'biplane-skirmish' },
        userHandle: 'marek',
        mode: 'build',
      }).abandonVariant,
    ).toBe('trash_game');
  });
});

describe('StudioShell interactions, flush guards & agent recovery', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    mockEditHandle.flushBeforeLeave.mockResolvedValue('ok');
    mockEditHandle.canPublish.mockReturnValue(true);
    mockEditHandle.publish.mockResolvedValue({ ok: true });
    mockEditHandle.reloadLatest.mockResolvedValue();
    mockEditHandle.forceKeepMine.mockResolvedValue(true);
    mockSealPreview.mockResolvedValue({ version: '20261221-7b2d8e' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
    setVisitSessionForTesting(null);
  });

  const renderShell = async (overrides: Partial<Parameters<typeof StudioShell>[0]> = {}) => {
    const openTab = vi.fn();
    const onPrefillChat = vi.fn();
    const baseStatus: SubmissionStatus = {
      status: 'in_review',
      slug: 'biplane-skirmish',
      canSeal: true,
      recentBuilds: [{ version: '20261221-7b2d8e', createdAt: 'now', mode: 'preview', verdict: 'green' }],
    };
    const props: Parameters<typeof StudioShell>[0] = {
      game: gameFixture(),
      shelfGames: [gameFixture()],
      studioStatus: baseStatus,
      userHandle: 'marek_dev',
      tab: 'thread',
      openTab,
      onSelectGame: vi.fn(),
      onNavigate: vi.fn(),
      onPlay: vi.fn(),
      isCompact: false,
      stageNode: createElement('div', { 'data-testid': 'mock-stage' }, 'Stage'),
      threadNode: createElement('div', { 'data-testid': 'mock-thread' }, 'Thread'),
      coverOf: () => undefined,
      inviteInboxesNode: createElement('div', { 'data-testid': 'mock-invites' }, 'Invite'),
      hasPendingInboxes: true,
      shareSlot: createElement('button', { type: 'button' }, 'Udostępnij'),
      health: null,
      days: 7,
      healthDays: null,
      truncated: false,
      scorecard: null,
      onDaysChange: vi.fn(),
      onOpenPlaytest: vi.fn(),
      onSelectPreviewVersion: vi.fn(),
      activePreviewVersion: null,
      playingVersion: null,
      onReverted: vi.fn(),
      onSwitchToPlatform: vi.fn(async () => {}),
      onDraftSharedChange: vi.fn(),
      onUnpublished: vi.fn(),
      onRemoved: vi.fn(),
      onLeftGame: vi.fn(),
      editorPushRef: { current: null },
      editorController: null,
      pendingCodeActions: null,
      onPendingCodeActionsConsumed: vi.fn(),
      onPreviewReady: vi.fn(),
      onActionsMenuCancelled: vi.fn(),
      onPrefillChat,
      mediaToken: 'tok-1',
      ...overrides,
    };
    await act(async () => {
      root.render(createElement(StudioShell, props));
    });
    return { openTab, onPrefillChat };
  };

  it('keeps invites pinned, and confirms what goes out with telemetry', async () => {
    const readEvents = startCapturedVisit();
    await renderShell();

    expect(host.querySelector('[data-testid="studio-pinned-inboxes"]')).not.toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')?.click();
    });
    const dialog = document.body.querySelector('[data-testid="studio-publish-view"]');
    expect(dialog?.textContent).toContain('#7b2d8e');
    expect(dialog?.textContent).toContain('operator');

    await act(async () => {
      dialog?.querySelector<HTMLButtonElement>('[data-testid="studio-submit-confirm"]')?.click();
      await Promise.resolve();
    });
    expect(mockSealPreview).toHaveBeenCalledWith('tok-1');
    expect(document.body.querySelector('[data-testid="studio-publish-sent"]')).not.toBeNull();
    expect(readEvents()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'studio_mode_opened', mode: 'build' }),
        expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'bar' }),
      ]),
    );
  });

  it('shows the Editor role and Owner publishes instead of Submit button for editors', async () => {
    await renderShell({ game: gameFixture({ viewerRole: 'editor' }), studioStatus: { status: 'building' } });
    expect(host.querySelector('[data-testid="studio-status-pill"]')?.textContent).toContain('Edytor');
    expect(host.querySelector('[data-testid="studio-owner-publishes"]')?.textContent).toContain('Publikuje właściciel');
    expect(host.querySelector('[data-testid="studio-submit-btn"]')).toBeNull();
  });

  it('shows No parameters empty state on /edit for non-editable games and flushes/guards on mode leave', async () => {
    const { openTab } = await renderShell({ tab: 'edit', game: gameFixture({ editable: false }) });
    expect(host.querySelector('[data-testid="studio-no-params"]')).not.toBeNull();
    expect(openTab).not.toHaveBeenCalled();

    // Now test editable game where flush returns conflict -> opens 409 conflict dialog.
    mockEditHandle.flushBeforeLeave.mockResolvedValue('conflict');
    const { openTab: openTab2 } = await renderShell({ tab: 'edit', game: gameFixture({ editable: true }) });
    expect(host.querySelector('[data-testid="mock-editor"]')).not.toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-mode-build"]')?.click();
      await Promise.resolve();
    });
    expect(openTab2).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="studio-save-guard-conflict"]')?.textContent).toContain(
      'Wczytaj najnowszy',
    );

    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="studio-save-guard-conflict"] button.studio-cta.is-main')
        ?.click();
      await Promise.resolve();
    });
    expect(mockEditHandle.forceKeepMine).toHaveBeenCalled();
    expect(openTab2).toHaveBeenCalledWith('thread');
  });

  it('plays the newest version from the publish page, not the older one on stage', async () => {
    const onSelectPreviewVersion = vi.fn();
    const onOpenPlaytest = vi.fn();
    await renderShell({ activePreviewVersion: '20261201-000001', onSelectPreviewVersion, onOpenPlaytest });
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')?.click());
    await act(async () =>
      document.body.querySelector<HTMLButtonElement>('[data-testid="studio-publish-play"]')?.click(),
    );
    expect(onSelectPreviewVersion).toHaveBeenCalledWith(null);
    expect(onOpenPlaytest).toHaveBeenCalledTimes(1);
  });

  it('guards leaving Edit from slots built outside the shell, such as Share', async () => {
    mockEditHandle.flushBeforeLeave.mockResolvedValue('conflict');
    const leaveEditRef = { current: null as ((action: () => void) => void) | null };
    const openTeam = vi.fn();
    await renderShell({ tab: 'edit', game: gameFixture({ editable: true }), leaveEditRef });
    await act(async () => {
      leaveEditRef.current!(openTeam);
      await Promise.resolve();
    });
    expect(document.body.querySelector('[data-testid="studio-save-guard-conflict"]')).not.toBeNull();
    expect(openTeam).not.toHaveBeenCalled();
  });

  it('asks about unsaved edits before the palette leaves Edit to play', async () => {
    mockEditHandle.flushBeforeLeave.mockResolvedValue('error');
    const onOpenPlaytest = vi.fn();
    const { openTab } = await renderShell({ tab: 'edit', game: gameFixture({ editable: true }), onOpenPlaytest });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    });
    const play = [...document.body.querySelectorAll<HTMLButtonElement>('.studio-cmd-item')].find((item) =>
      item.textContent?.includes(i18n.t('studioPanel.overview.playtest')),
    );
    await act(async () => {
      play!.click();
      await Promise.resolve();
    });
    expect(document.body.querySelector('[data-testid="studio-save-guard-error"]')).not.toBeNull();
    expect(openTab).not.toHaveBeenCalled();
    expect(onOpenPlaytest).not.toHaveBeenCalled();
  });

  it('renders self-agent red gate CTA, one way back on phones, and CodeSurfaceAgentRecovery diff', async () => {
    const onSwitchToPlatform = vi.fn(async () => {});
    const { onPrefillChat } = await renderShell({
      isCompact: true,
      onSwitchToPlatform,
      studioStatus: {
        status: 'needs_changes',
        builder: 'self',
        lastAgentSignalAt: '2026-12-21T00:00:00Z',
        stall: 'quiet',
        recentBuilds: [{ version: '20261221-bad111', createdAt: 'now', mode: 'preview', verdict: 'red' }],
      },
    });
    expect(host.querySelector('[data-testid="studio-side-title"]')?.textContent).toBe(
      'Ostatnia wersja nie przeszła testów',
    );
    expect(host.querySelector('[data-testid="studio-self-gate-red"]')?.textContent).toContain(
      'Przekaż błędy swojemu agentowi',
    );
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-self-gate-red"] .primary-btn')?.click();
    });
    expect(onPrefillChat).toHaveBeenCalled();

    expect(host.querySelector('[data-testid="studio-project-rail"]')).toBeNull();
    expect(host.querySelector('[data-testid="studio-back"]')).not.toBeNull();

    // Render CodeSurfaceAgentRecovery in diff & self_warning modes.
    const onTake = vi.fn();
    const onRestore = vi.fn();
    await act(async () => {
      root.render(
        createElement('div', null, [
          createElement(CodeSurfaceAgentRecovery, { key: 'w', mode: 'self_warning' }),
          createElement(CodeSurfaceAgentRecovery, {
            key: 'd',
            mode: 'diff',
            filePath: 'game.ts',
            serverContent: 'const speed = 1;',
            heldContent: 'const speed = 2;',
            onTakeAgentVersion: onTake,
            onRestoreMyChange: onRestore,
          }),
        ]),
      );
    });
    expect(host.querySelector('[data-testid="code-self-agent-warning"]')?.textContent).toContain(
      'Twój agent może teraz zmieniać te same pliki',
    );
    expect(host.querySelector('[data-testid="code-agent-diff-banner"]')?.textContent).toContain('Weź wersję agenta');
    expect(host.querySelector('[data-testid="code-agent-diff-banner"]')?.textContent).toContain('Przywróć moją zmianę');
  });
});
