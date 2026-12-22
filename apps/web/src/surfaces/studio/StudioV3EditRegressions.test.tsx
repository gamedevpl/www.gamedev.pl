// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { EditorDefinition, StudioGame } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { VisitSession, setVisitSessionForTesting, type VisitTelemetrySend } from '../../visitTelemetry.js';
import { CodeSurfaceApiError } from './codeSurfaceApi.js';
import { resetCodeSurfaceSessionState } from './codeSurfaceSessionState.js';
import type { StudioV3EditHandle } from './studioV3EditHandle.js';

const apiMocks = vi.hoisted(() => ({
  fetchCodeSurfaceSources: vi.fn(),
  stageCodeSurfaceFile: vi.fn(),
  deliverCodeSurface: vi.fn(),
  fetchGameEditor: vi.fn(),
  putEditorDraft: vi.fn(),
  publishEditorContent: vi.fn(),
  sealPreview: vi.fn(),
}));

vi.mock('./codeSurfaceApi.js', async () => {
  const actual = await vi.importActual<typeof import('./codeSurfaceApi.js')>('./codeSurfaceApi.js');
  return {
    ...actual,
    fetchCodeSurfaceSources: apiMocks.fetchCodeSurfaceSources,
    stageCodeSurfaceFile: apiMocks.stageCodeSurfaceFile,
    deliverCodeSurface: apiMocks.deliverCodeSurface,
  };
});
vi.mock('./CodeMirrorEditor.js', () => ({
  default: (props: { value: string; onChange: (value: string) => void; readOnly?: boolean }) =>
    createElement('textarea', {
      className: 'code-surface-editor',
      value: props.value,
      readOnly: props.readOnly,
      onChange: (event: { target: { value: string } }) => props.onChange(event.target.value),
    }),
}));
vi.mock('./webmcp.js', async () => {
  const actual = await vi.importActual<typeof import('./webmcp.js')>('./webmcp.js');
  return { ...actual, registerCodeSurfaceWebMcpTools: vi.fn(() => () => {}) };
});
vi.mock('../../studioApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../studioApi.js')>('../../studioApi.js');
  return {
    ...actual,
    fetchGameEditor: apiMocks.fetchGameEditor,
    putEditorDraft: apiMocks.putEditorDraft,
    publishEditorContent: apiMocks.publishEditorContent,
  };
});
vi.mock('../../submissionApi.js', async () => {
  const actual = await vi.importActual<typeof import('../../submissionApi.js')>('../../submissionApi.js');
  return { ...actual, sealPreview: apiMocks.sealPreview };
});
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({
    user: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev', studioRedesign: true },
    logout: vi.fn(),
    deleteAccount: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));
vi.mock('./studioStatusStore.js', () => ({ pokeStudioStatus: vi.fn() }));

const { CodeSurface } = await import('./CodeSurface.js');
const { EditorPanel } = await import('./EditorPanel.js');
const { StudioV3Shell } = await import('./StudioV3Shell.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeCodeError(status: number, code: string, message: string): CodeSurfaceApiError {
  const err = new CodeSurfaceApiError(message);
  err.status = status;
  err.code = code;
  return err;
}

function sourcesFixture(content = 'const v = 1;', version = 'v1') {
  return {
    slug: 'biplane-skirmish',
    version,
    readOnly: false,
    deleted: [],
    staged: { totalBytes: 20, maxBytes: 1_000_000, maxFiles: 60, updatedAt: 'now' },
    files: [{ path: 'game.ts', content, base: content }],
  };
}

function setTextarea(el: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setRange(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function baseGame(overrides: Partial<StudioShelfGame> = {}): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    lastKnownStatus: 'in_review',
    editable: true,
    codeSurface: true,
    publishedAt: '2026-12-20T00:00:00Z',
    publishedVersion: '20261220-3fa9c1',
    createdAt: '2026-12-19T00:00:00Z',
    ...overrides,
  };
}

function shellProps(overrides: Partial<Parameters<typeof StudioV3Shell>[0]> = {}): Parameters<typeof StudioV3Shell>[0] {
  const game = baseGame();
  return {
    game,
    shelfGames: [game],
    studioStatus: { status: 'in_review', slug: 'biplane-skirmish', canSeal: true } as SubmissionStatus,
    userHandle: 'marek_dev',
    tab: 'edit',
    openTab: vi.fn(),
    onSelectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    isCompact: false,
    stageHasHtml: true,
    stageRawHtml: '<html></html>',
    stageNode: createElement('div'),
    threadNode: createElement('div'),
    renderShelfSidebar: () => null,
    inviteInboxesNode: null,
    hasPendingInboxes: false,
    shareSlot: null,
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
    onPrefillChat: vi.fn(),
    mediaToken: 'tok-1',
    ...overrides,
  };
}

describe('PR 2291 edit, code & save-guard regressions (items 5, 6, 7, 8, 13, 14, 15)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.clearAllMocks();
    resetCodeSurfaceSessionState();
    apiMocks.putEditorDraft.mockResolvedValue({ revision: 1, updatedAt: 'now' });
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: { version: 1, params: {}, content: {} },
      content: { params: {} },
      draft: null,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    document.body.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
    setVisitSessionForTesting(null);
    vi.useRealTimers();
  });

  it('item 5 + r2#3: preserves text typed during in-flight 409 agent_round across remount', async () => {
    vi.useFakeTimers();
    let rejectSave!: (err: unknown) => void;
    apiMocks.fetchCodeSurfaceSources.mockResolvedValueOnce(sourcesFixture('const v = 1;', 'v1'));
    apiMocks.stageCodeSurfaceFile.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        }),
    );

    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), embeddedInStudioV3: true }));
      await flush();
    });
    expect(host.querySelector('.code-surface-head .studio-head-action')).toBeNull();

    const editor = host.querySelector<HTMLTextAreaElement>('.code-surface-editor')!;
    await act(async () => {
      setTextarea(editor, 'PIERWSZE');
      await vi.advanceTimersByTimeAsync(1500);
    });
    // User keeps typing while the first save is in flight.
    await act(async () => {
      setTextarea(editor, 'PIERWSZE DRUGIE');
    });
    await act(async () => {
      rejectSave(makeCodeError(409, 'agent_round', 'Agent running'));
      await flush();
    });
    expect(host.querySelector('[data-testid="code-agent-held-banner"]')).not.toBeNull();

    await act(async () => {
      root.render(createElement('div', null, 'Build mode'));
    });
    apiMocks.fetchCodeSurfaceSources.mockResolvedValueOnce(sourcesFixture('const v = 2;', 'v2'));
    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), embeddedInStudioV3: true }));
      await flush();
    });
    const diffBanner = host.querySelector('[data-testid="code-agent-diff-banner"]');
    expect(diffBanner?.textContent).toContain('PIERWSZE DRUGIE');
    expect(diffBanner?.textContent).toContain('Weź wersję agenta');
    expect(diffBanner?.textContent).toContain('Przywróć moją zmianę');
  });

  it('r2#2: flushes pending code autosave with keepalive on visibilitychange hidden', async () => {
    vi.useFakeTimers();
    apiMocks.fetchCodeSurfaceSources.mockResolvedValueOnce(sourcesFixture());
    apiMocks.stageCodeSurfaceFile.mockResolvedValue({
      staged: { totalBytes: 20, maxBytes: 1_000_000, maxFiles: 60, updatedAt: 'now' },
    });

    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), embeddedInStudioV3: true }));
      await flush();
    });
    const editor = host.querySelector<HTMLTextAreaElement>('.code-surface-editor')!;
    await act(async () => {
      setTextarea(editor, 'const v = 77;');
    });
    const prevVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    try {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await flush();
      });
    } finally {
      if (prevVisibility) Object.defineProperty(document, 'visibilityState', prevVisibility);
      else delete (document as unknown as { visibilityState?: unknown }).visibilityState;
    }
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledWith('biplane-skirmish', 'game.ts', 'const v = 77;', {
      rebuild: false,
      keepalive: true,
    });
  });

  it('item 6: retries failed 500 code saves on flushBeforeLeave and blocks deliver until server accepts', async () => {
    vi.useFakeTimers();
    const handleRef: { current: StudioV3EditHandle | null } = { current: null };
    apiMocks.fetchCodeSurfaceSources.mockResolvedValue(sourcesFixture());
    apiMocks.stageCodeSurfaceFile.mockRejectedValue(makeCodeError(500, 'internal', 'Server 500'));

    await act(async () => {
      root.render(
        createElement(CodeSurface, {
          slug: 'biplane-skirmish',
          onBack: vi.fn(),
          embeddedInStudioV3: true,
          editHandleRef: handleRef,
        }),
      );
      await flush();
    });

    const editor = host.querySelector<HTMLTextAreaElement>('.code-surface-editor')!;
    await act(async () => {
      setTextarea(editor, 'const v = 99;');
      await vi.advanceTimersByTimeAsync(1500);
      await flush();
    });
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(1);

    let outcome = '';
    await act(async () => {
      outcome = await handleRef.current!.flushBeforeLeave();
    });
    expect(outcome).toBe('error');
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(2);

    let pubRes: { ok: boolean } = { ok: true };
    await act(async () => {
      pubRes = await handleRef.current!.publish();
    });
    expect(pubRes.ok).toBe(false);
    expect(apiMocks.deliverCodeSurface).not.toHaveBeenCalled();

    apiMocks.stageCodeSurfaceFile.mockResolvedValueOnce({
      staged: { totalBytes: 20, maxBytes: 1_000_000, maxFiles: 60, updatedAt: 'now' },
    });
    await act(async () => {
      outcome = await handleRef.current!.flushBeforeLeave();
    });
    expect(outcome).toBe('ok');
  });

  it('items 7, 13, 14, 15: disables Submit on no-params Edit, keeps dialog on failed deliver, avoids double telemetry', async () => {
    const batches: Parameters<VisitTelemetrySend>[0][] = [];
    const session = new VisitSession(
      'reg-visit',
      0,
      (b) => batches.push(b),
      () => 10,
    );
    setVisitSessionForTesting(session);

    await act(async () => {
      root.render(
        createElement(
          StudioV3Shell,
          shellProps({ game: baseGame({ editable: false }), shelfGames: [baseGame({ editable: false })], tab: 'edit' }),
        ),
      );
      await flush();
    });
    expect(host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-submit-btn"]')?.disabled).toBe(true);
    expect(apiMocks.sealPreview).not.toHaveBeenCalled();

    apiMocks.fetchCodeSurfaceSources.mockResolvedValue({
      slug: 'biplane-skirmish',
      version: 'v1',
      readOnly: false,
      deleted: [],
      staged: { totalBytes: 30, maxBytes: 1_000_000, maxFiles: 60, updatedAt: 'now' },
      files: [{ path: 'game.ts', content: 'export const a = 2;', base: 'export const a = 1;', stagedBy: 'owner' }],
    });
    apiMocks.deliverCodeSurface.mockRejectedValueOnce(makeCodeError(500, 'failed', 'Deliver failed'));
    await act(async () => {
      root.render(createElement(StudioV3Shell, shellProps({ tab: 'code' })));
      await flush();
    });
    expect(host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-submit-btn"]')?.disabled).toBe(false);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-submit-btn"]')?.click();
    });
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>(
          '.studio-submit-confirm-card .studio-submit-confirm-actions button.primary-btn',
        )
        ?.click();
      await flush();
    });
    const dialog = document.body.querySelector('.studio-submit-confirm-card');
    expect(dialog?.textContent).toContain('Deliver failed');
    session.flush();
    const ctaEvents = batches.flatMap((b) => b.events).filter((e) => e.type === 'studio_publish_cta_clicked');
    expect(ctaEvents).toEqual([expect.objectContaining({ type: 'studio_publish_cta_clicked', via: 'bar' })]);
  });

  it('item 8: flushes dirty params on logo, avatar profile, drawer home, and unmount (browser Back)', async () => {
    vi.useFakeTimers();
    const onNavigate = vi.fn();
    const def: EditorDefinition = {
      version: 1,
      params: { speed: { type: 'int', min: 1, max: 10, default: 5, label: { en: 'Speed', pl: 'Prędkość' } } },
      content: {},
    };
    apiMocks.fetchGameEditor.mockResolvedValue({ definition: def, content: { params: { speed: 5 } }, draft: null });
    apiMocks.putEditorDraft.mockRejectedValueOnce(new Error('Network down'));

    await act(async () => {
      root.render(createElement(StudioV3Shell, shellProps({ tab: 'edit', onNavigate, isCompact: false })));
      await flush();
    });
    expect(host.querySelector('.editor-panel-head > .studio-head-action')).toBeNull();
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '8');
    });

    // Logo click triggers flush; server fails -> blocks navigation and opens guard dialog.
    await act(async () => {
      host.querySelector<HTMLAnchorElement>('a.studio-v3-brand')?.click();
      await flush();
    });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="studio-save-guard-error"]')).not.toBeNull();

    // Stay, then retry via avatar -> My profile once server recovers.
    await act(async () => {
      document.body
        .querySelectorAll<HTMLButtonElement>('[data-testid="studio-save-guard-error"] button.secondary-btn')[1]
        ?.click();
    });
    apiMocks.putEditorDraft.mockResolvedValueOnce({ revision: 1, updatedAt: 'now' });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="avatar-menu-trigger"]')?.click();
    });
    await act(async () => {
      host.querySelector<HTMLAnchorElement>('[data-testid="avatar-menu-profile"]')?.click();
      await flush();
    });
    expect(onNavigate).toHaveBeenCalledWith('/marek_dev');

    // Drawer back link also guards dirty edits.
    apiMocks.putEditorDraft.mockRejectedValueOnce(new Error('Still down'));
    await act(async () => {
      root.render(createElement(StudioV3Shell, shellProps({ tab: 'edit', onNavigate, isCompact: true })));
      await flush();
    });
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '7');
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-v3-drawer-open"]')?.click();
    });
    const drawerBack = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.studio-v3-drawer-action')).find(
      (btn) => btn.textContent?.includes('Wróć do gamedev.pl'),
    );
    expect(drawerBack).toBeDefined();
    await act(async () => {
      drawerBack?.click();
      await flush();
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[data-testid="studio-save-guard-error"]')).not.toBeNull();

    // Unmount before debounce (browser Back) flushes immediately with keepalive.
    const editorGame: StudioGame = {
      token: 'tok-e',
      title: 'Biplane',
      slug: 'biplane-skirmish',
      createdAt: '2026-12-19T00:00:00Z',
      lastKnownStatus: 'published',
    };
    apiMocks.putEditorDraft.mockClear();
    apiMocks.putEditorDraft.mockResolvedValue({ revision: 2, updatedAt: 'now' });
    await act(async () => {
      root.render(
        createElement(EditorPanel, {
          game: editorGame,
          onOpenPlaytest: vi.fn(),
          onBack: vi.fn(),
          embeddedInStudioV3: true,
        }),
      );
      await flush();
    });
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '9');
    });
    await act(async () => {
      root.render(createElement('div'));
    });
    expect(apiMocks.putEditorDraft).toHaveBeenCalledWith(
      'biplane-skirmish',
      expect.objectContaining({ params: { speed: 9 } }),
      0,
      { keepalive: true },
    );
  });
});
