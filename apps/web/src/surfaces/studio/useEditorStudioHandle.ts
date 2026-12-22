import { useEffect, useMemo, type MutableRefObject } from 'react';
import { formatBuildTag } from '../../buildBarModel.js';
import type { EditorContentDoc, EditorLabel, GameEditorState, StudioApiError } from '../../studioApi.js';
import { computeEditorChangeSummary, editorHasBoard } from './editorChangeSummary.js';
import type { StudioEditHandle, StudioFlushOutcome, StudioPublishResult } from './studioEditHandle.js';

export type EditorPublishErrorResult =
  | { state: { kind: 'cooldown'; retryAfterMs?: number }; error: string }
  | { state: { kind: 'waiting' }; error: string }
  | { state: { kind: 'error'; message: string }; error: string };

export function mapEditorPublishError(error: unknown, t: (key: string) => string): EditorPublishErrorResult {
  const apiError = error as StudioApiError;
  if (apiError.status === 429) {
    return {
      state: { kind: 'cooldown', retryAfterMs: apiError.retryAfterMs },
      error: t('studioPanel.editor.cooldown'),
    };
  }
  if (apiError.status === 409 && apiError.code === 'not_sealed') {
    return { state: { kind: 'waiting' }, error: t('studioPanel.editor.notSealed') };
  }
  const message = apiError.detail ?? apiError.message;
  return { state: { kind: 'error', message }, error: message };
}

export function useEditorStudioHandle(
  handleRef: MutableRefObject<StudioEditHandle | null> | undefined,
  deps: {
    editor: GameEditorState | null;
    content: EditorContentDoc;
    labelFor: (label: EditorLabel) => string;
    controllerLive: boolean;
    ensureSaved: () => Promise<StudioFlushOutcome>;
    saveNow: (overwrite?: boolean) => Promise<boolean>;
    reload: () => Promise<void>;
    publishNow: () => Promise<StudioPublishResult>;
    canPublish: boolean;
    disabledReason?: string | null;
    noChangesReason?: string;
    onCanPublishChange?: (can: boolean) => void;
    onDisabledReasonChange?: (reason: string | null) => void;
    onHasBoardChange?: (hasBoard: boolean) => void;
  },
): void {
  const {
    editor,
    content,
    labelFor,
    controllerLive,
    ensureSaved,
    saveNow,
    reload,
    publishNow,
    canPublish: canPublishBase,
    disabledReason,
    noChangesReason,
    onCanPublishChange,
    onDisabledReasonChange,
    onHasBoardChange,
  } = deps;

  const hasBoard = useMemo(
    () => editorHasBoard(editor?.definition, controllerLive),
    [editor?.definition, controllerLive],
  );
  const summary = useMemo(() => computeEditorChangeSummary(editor, content, labelFor), [editor, content, labelFor]);
  const canPublish = canPublishBase && summary.hasChanges;
  const effectiveReason = disabledReason ?? (!summary.hasChanges ? (noChangesReason ?? null) : null);

  useEffect(() => {
    onHasBoardChange?.(hasBoard);
    return () => {
      onHasBoardChange?.(false);
    };
  }, [hasBoard, onHasBoardChange]);

  useEffect(() => {
    onCanPublishChange?.(canPublish);
    return () => {
      onCanPublishChange?.(false);
    };
  }, [canPublish, onCanPublishChange]);

  useEffect(() => {
    onDisabledReasonChange?.(effectiveReason);
    return () => {
      onDisabledReasonChange?.(null);
    };
  }, [effectiveReason, onDisabledReasonChange]);

  useEffect(() => {
    if (!handleRef) return;
    const versionTag = formatBuildTag(editor?.version ?? null);
    handleRef.current = {
      flushBeforeLeave: () => ensureSaved(),
      publish: () => publishNow(),
      reloadLatest: async () => {
        await reload();
      },
      forceKeepMine: async () => saveNow(true),
      canPublish: () => canPublish,
      disabledReason: () => effectiveReason,
      describeChanges: () => ({ versionTag, items: summary.items }),
    };
    return () => {
      handleRef.current = null;
    };
  }, [
    handleRef,
    editor?.version,
    ensureSaved,
    saveNow,
    reload,
    publishNow,
    canPublish,
    effectiveReason,
    summary.items,
  ]);
}
