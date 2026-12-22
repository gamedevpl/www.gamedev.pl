// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/index.js';
import type { EditorDefinition, StudioGame } from '../../studioApi.js';
import type { StudioShelfGame } from '../../studioShelf.js';
import type { SubmissionStatus } from '../../submissionApi.js';
import { CodeSurfaceApiError } from './codeSurfaceApi.js';
import { resetCodeSurfaceSessionState } from './codeSurfaceSessionState.js';
import type { StudioEditHandle } from './studioEditHandle.js';

const apiMocks = vi.hoisted(() => ({
  fetchCodeSurfaceSources: vi.fn(),
  stageCodeSurfaceFile: vi.fn(),
  deliverCodeSurface: vi.fn(),
  discardCodeSurfaceEdits: vi.fn(),
  fetchGameEditor: vi.fn(),
  putEditorDraft: vi.fn(),
  publishEditorContent: vi.fn(),
  listMySubmissions: vi.fn(),
  getSubmissionStatus: vi.fn(),
}));

vi.mock('./codeSurfaceApi.js', async () => {
  const actual = await vi.importActual<typeof import('./codeSurfaceApi.js')>('./codeSurfaceApi.js');
  return {
    ...actual,
    fetchCodeSurfaceSources: apiMocks.fetchCodeSurfaceSources,
    stageCodeSurfaceFile: apiMocks.stageCodeSurfaceFile,
    deliverCodeSurface: apiMocks.deliverCodeSurface,
    discardCodeSurfaceEdits: apiMocks.discardCodeSurfaceEdits,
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
  return {
    ...actual,
    listMySubmissions: apiMocks.listMySubmissions,
    getSubmissionStatus: apiMocks.getSubmissionStatus,
  };
});
vi.mock('../../NotificationBell.js', () => ({
  NotificationBell: () => createElement('button', { type: 'button', 'data-testid': 'mock-bell' }, 'Bell'),
}));
vi.mock('../../AuthContext.js', () => ({
  useAuth: () => ({
    user: { uid: 'g:owner', name: 'Marek', handle: 'marek_dev' },
    logout: vi.fn(),
    deleteAccount: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));
vi.mock('./studioStatusStore.js', () => ({
  pokeStudioStatus: vi.fn(),
  subscribeStudioStatus: vi.fn(() => () => {}),
}));

const { CodeSurface } = await import('./CodeSurface.js');
const { EditorPanel } = await import('./EditorPanel.js');
const { StudioShell } = await import('./StudioShell.js');

async function flush() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

function makeCodeError(status: number, code: string, message: string): CodeSurfaceApiError {
  const err = new CodeSurfaceApiError(message);
  err.status = status;
  err.code = code;
  return err;
}

function sourcesFixture(content = 'const n = 1;') {
  return {
    slug: 'biplane-skirmish',
    version: 'v1',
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

const SPEED_DEF: EditorDefinition = {
  version: 1,
  params: { speed: { type: 'int', label: { en: 'Speed', pl: 'Prędkość' }, default: 5, min: 1, max: 10 } },
  content: {},
};

function baseGame(): StudioShelfGame {
  return {
    token: 'tok-1',
    title: 'Biplane Skirmish',
    slug: 'biplane-skirmish',
    createdAt: '2026-12-20T00:00:00Z',
    lastKnownStatus: 'published',
    editable: true,
    codeSurface: true,
    publishedAt: '2026-12-20T00:00:00Z',
    publishedVersion: '20261220-3fa9c1',
    viewerRole: 'owner',
  };
}

function shellEditProps() {
  const game = baseGame();
  const status: SubmissionStatus = {
    status: 'published',
    slug: game.slug ?? undefined,
    recentBuilds: [
      { version: '20261221-8bc402', verdict: 'green', mode: 'preview', createdAt: '2026-12-21T00:00:00Z' },
    ],
  };
  return {
    game,
    shelfGames: [game],
    studioStatus: status,
    userHandle: 'marek_dev',
    tab: 'edit' as const,
    openTab: vi.fn(),
    onSelectGame: vi.fn(),
    onNavigate: vi.fn(),
    onPlay: vi.fn(),
    isCompact: false,
    stageHasHtml: true,
    stageRawHtml: '<html></html>',
    stageNode: createElement('div', { 'data-testid': 'stage' }),
    threadNode: createElement('div', { 'data-testid': 'thread' }),
    renderShelfSidebar: () => createElement('div'),
    inviteInboxesNode: null,
    hasPendingInboxes: false,
    shareSlot: null,
    health: null,
    days: 7 as const,
    healthDays: [],
    truncated: false,
    scorecard: null,
    onDaysChange: vi.fn(),
    onOpenPlaytest: vi.fn(),
    onSelectPreviewVersion: vi.fn(),
    activePreviewVersion: null,
    playingVersion: '20261221-8bc402',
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
    mediaToken: game.token,
  };
}

describe('Studio Edit & Code save/publish safety', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18n.changeLanguage('pl');
    vi.useFakeTimers();
    vi.clearAllMocks();
    resetCodeSurfaceSessionState();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
    resetCodeSurfaceSessionState();
  });

  it('waits for in-flight draft save and blocks publish on 409 conflict', async () => {
    let resolveDraft!: (v: { revision: number; updatedAt: string }) => void;
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: SPEED_DEF,
      content: { params: { speed: 5 } },
      draft: null,
    });
    apiMocks.putEditorDraft.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDraft = resolve;
        }),
    );
    apiMocks.publishEditorContent.mockResolvedValue({ version: 'v2', jobId: 2 });

    const editHandleRef: { current: StudioEditHandle | null } = { current: null };
    await act(async () => {
      root.render(
        createElement(EditorPanel, {
          game: baseGame() as StudioGame,
          onOpenPlaytest: vi.fn(),
          onBack: vi.fn(),
          editHandleRef,
        }),
      );
      await flush();
    });

    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '6');
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    expect(apiMocks.putEditorDraft).toHaveBeenCalledTimes(1);
    expect(editHandleRef.current?.canPublish()).toBe(true);

    let publishPromise!: Promise<{ ok: boolean }>;
    await act(async () => {
      publishPromise = editHandleRef.current!.publish();
      await flush();
    });
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(0);

    await act(async () => {
      resolveDraft({ revision: 2, updatedAt: 'now' });
      const res = await publishPromise;
      expect(res.ok).toBe(true);
    });
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(1);

    // 409 conflict blocks publish with zero extra /publish calls.
    apiMocks.putEditorDraft.mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409 }));
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '7');
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    expect(editHandleRef.current?.canPublish()).toBe(false);

    await act(async () => {
      const res = await editHandleRef.current!.publish();
      expect(res.ok).toBe(false);
    });
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(1);
  });

  it('disables confirm while waiting on 409 not_sealed and closes on retry success', async () => {
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: SPEED_DEF,
      content: { params: { speed: 5 } },
      draft: { content: { params: { speed: 6 } }, revision: 1, updatedAt: 'now' },
    });
    apiMocks.publishEditorContent
      .mockRejectedValueOnce(Object.assign(new Error('not_sealed'), { status: 409, code: 'not_sealed' }))
      .mockResolvedValueOnce({ version: 'v2', jobId: 2 });
    apiMocks.listMySubmissions.mockResolvedValue([{ token: 'tok-1', slug: 'biplane-skirmish' }]);

    await act(async () => {
      root.render(createElement(StudioShell, shellEditProps()));
      await flush();
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')!.click();
      await flush();
    });

    const confirmBtn = () =>
      document.body.querySelector<HTMLButtonElement>('.studio-submit-confirm-actions .primary-btn');
    let resolveStatus!: (v: { status: string; phase: string }) => void;
    apiMocks.getSubmissionStatus.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStatus = resolve;
        }),
    );

    await act(async () => {
      confirmBtn()!.click();
      await flush();
    });

    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[data-testid="studio-submit-waiting"]')).not.toBeNull();
    expect(confirmBtn()!.disabled).toBe(true);

    await act(async () => {
      resolveStatus({ status: 'needs_changes', phase: 'ready_for_review' });
      await flush();
    });

    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(2);
    expect(document.body.querySelector('.studio-submit-confirm-card')).toBeNull();
  });

  it('re-stages unsaved CodeSurface draft on remount after 500 before deliver', async () => {
    apiMocks.fetchCodeSurfaceSources.mockResolvedValue(sourcesFixture('const n = 1;'));
    apiMocks.stageCodeSurfaceFile.mockRejectedValueOnce(makeCodeError(500, 'internal', 'boom'));
    apiMocks.deliverCodeSurface.mockResolvedValue({ accepted: true });

    const editHandleRef: { current: StudioEditHandle | null } = { current: null };
    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), editHandleRef }));
      await flush();
    });

    await act(async () => {
      setTextarea(host.querySelector<HTMLTextAreaElement>('textarea.code-surface-editor')!, 'const n = 1; // NEW');
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    apiMocks.stageCodeSurfaceFile.mockResolvedValue({
      staged: { totalBytes: 30, maxBytes: 1_000_000, maxFiles: 60, updatedAt: 'now' },
    });
    root = createRoot(host);
    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), editHandleRef }));
      await flush();
    });
    expect(host.querySelector<HTMLTextAreaElement>('textarea.code-surface-editor')?.value).toBe('const n = 1; // NEW');

    await act(async () => {
      const res = await editHandleRef.current!.publish();
      expect(res.ok).toBe(true);
    });
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(2);
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenLastCalledWith(
      'biplane-skirmish',
      'game.ts',
      'const n = 1; // NEW',
      { rebuild: false },
    );
    expect(apiMocks.deliverCodeSurface).toHaveBeenCalledTimes(1);
  });

  it('clears failed CodeSurface saves on discard and ignores late rejections', async () => {
    let rejectInFlight!: (err: Error) => void;
    apiMocks.fetchCodeSurfaceSources.mockResolvedValue(sourcesFixture('const n = 1;'));
    apiMocks.stageCodeSurfaceFile
      .mockRejectedValueOnce(makeCodeError(500, 'internal', 'first fail'))
      .mockImplementationOnce(
        () =>
          new Promise((_res, rej) => {
            rejectInFlight = rej;
          }),
      );
    apiMocks.discardCodeSurfaceEdits.mockResolvedValue({ cleared: 1 });

    const editHandleRef: { current: StudioEditHandle | null } = { current: null };
    await act(async () => {
      root.render(createElement(CodeSurface, { slug: 'biplane-skirmish', onBack: vi.fn(), editHandleRef }));
      await flush();
    });

    await act(async () => {
      setTextarea(host.querySelector<HTMLTextAreaElement>('textarea.code-surface-editor')!, 'const n = 2;');
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    await act(async () => {
      setTextarea(host.querySelector<HTMLTextAreaElement>('textarea.code-surface-editor')!, 'const n = 3;');
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(2);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('.code-surface-discard')!.click();
      await flush();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="code-tree-confirm"]')!.click();
      await flush();
    });
    expect(apiMocks.discardCodeSurfaceEdits).toHaveBeenCalledTimes(1);

    await act(async () => {
      rejectInFlight(makeCodeError(500, 'internal', 'late fail'));
      await flush();
    });
    const outcome = await act(async () => editHandleRef.current!.flushBeforeLeave());
    expect(outcome).toBe('ok');
    expect(apiMocks.stageCodeSurfaceFile).toHaveBeenCalledTimes(2);
  });

  it('confirming in dialog during in-flight autosave sends one publish, and 409 keeps dialog open with reason', async () => {
    let resolveDraft!: (v: { revision: number; updatedAt: string }) => void;
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: SPEED_DEF,
      content: { params: { speed: 5 } },
      draft: null,
    });
    apiMocks.putEditorDraft.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDraft = resolve;
        }),
    );
    apiMocks.publishEditorContent.mockResolvedValue({ version: 'v2', jobId: 2 });

    await act(async () => {
      root.render(createElement(StudioShell, shellEditProps()));
      await flush();
    });

    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '6');
      await flush();
    });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')!.click();
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    expect(apiMocks.putEditorDraft).toHaveBeenCalledTimes(1);

    const confirmBtn = () =>
      document.body.querySelector<HTMLButtonElement>('.studio-submit-confirm-actions .primary-btn');
    await act(async () => {
      confirmBtn()!.click();
      await flush();
    });
    expect(document.body.querySelector('.studio-submit-confirm-card')).not.toBeNull();
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(0);

    await act(async () => {
      resolveDraft({ revision: 2, updatedAt: 'now' });
      await flush();
    });
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('.studio-submit-confirm-card')).toBeNull();

    // 409 before confirming keeps the dialog open with a reason.
    apiMocks.putEditorDraft.mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409 }));
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '7');
      host.querySelector<HTMLButtonElement>('[data-testid="studio-submit-btn"]')!.click();
      await vi.advanceTimersByTimeAsync(1600);
      await flush();
    });
    await act(async () => {
      confirmBtn()!.click();
      await flush();
    });
    expect(document.body.querySelector('.studio-submit-confirm-card')).not.toBeNull();
    expect(document.body.querySelector('.studio-submit-confirm-card [role="alert"]')?.textContent).toBeTruthy();
    expect(apiMocks.publishEditorContent).toHaveBeenCalledTimes(1);
  });

  it('guards unsaved edits when the command palette opens a Manage tab', async () => {
    apiMocks.fetchGameEditor.mockResolvedValue({
      definition: SPEED_DEF,
      content: { params: { speed: 5 } },
      draft: null,
    });
    apiMocks.putEditorDraft.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    const props = shellEditProps();
    await act(async () => {
      root.render(createElement(StudioShell, props));
      await flush();
    });
    await act(async () => {
      setRange(host.querySelector<HTMLInputElement>('input[type="range"]')!, '6');
      await flush();
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
    });
    const palette = document.body.querySelector('[data-testid="studio-command-palette"]')!;
    const target = [...palette.querySelectorAll('button')].find((el) => el.textContent?.includes('Ustawienia gry'));
    await act(async () => {
      target!.click();
      await flush();
    });
    expect(props.openTab).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-testid="studio-save-guard-error"]')).not.toBeNull();
    apiMocks.putEditorDraft.mockReset();
  });
});
