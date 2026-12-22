import { useEffect, type MutableRefObject } from 'react';
import type { StudioApiError } from '../../studioApi.js';
import type { EditorDocumentSaveState } from './useEditorDocument.js';
import type { StudioV3EditHandle, StudioV3FlushOutcome, StudioV3PublishResult } from './studioV3EditHandle.js';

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

export function useEditorV3Handle(
  handleRef: MutableRefObject<StudioV3EditHandle | null> | undefined,
  deps: {
    saveState: EditorDocumentSaveState;
    saveNow: (overwrite?: boolean) => Promise<boolean>;
    reload: () => Promise<void>;
    publishNow: (recordClick?: boolean) => Promise<StudioV3PublishResult>;
    canPublish: boolean;
    onCanPublishChange?: (can: boolean) => void;
  },
): void {
  const { saveState, saveNow, reload, publishNow, canPublish, onCanPublishChange } = deps;

  useEffect(() => {
    onCanPublishChange?.(canPublish);
    return () => {
      onCanPublishChange?.(false);
    };
  }, [canPublish, onCanPublishChange]);

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: async (): Promise<StudioV3FlushOutcome> => {
        if (saveState === 'conflict') return 'conflict';
        if (saveState === 'clean' || saveState === 'saved') return 'ok';
        const ok = await saveNow();
        return ok ? 'ok' : 'error';
      },
      publish: () => publishNow(false),
      reloadLatest: async () => {
        await reload();
      },
      forceKeepMine: async () => saveNow(true),
      canPublish: () => canPublish,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, saveState, saveNow, reload, publishNow, canPublish]);
}
