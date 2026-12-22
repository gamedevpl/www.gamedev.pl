import { useEffect, type MutableRefObject } from 'react';
import type { StudioApiError } from '../../studioApi.js';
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
    ensureSaved: () => Promise<StudioFlushOutcome>;
    saveNow: (overwrite?: boolean) => Promise<boolean>;
    reload: () => Promise<void>;
    publishNow: () => Promise<StudioPublishResult>;
    canPublish: boolean;
    disabledReason?: string | null;
    onCanPublishChange?: (can: boolean) => void;
  },
): void {
  const { ensureSaved, saveNow, reload, publishNow, canPublish, disabledReason, onCanPublishChange } = deps;

  useEffect(() => {
    onCanPublishChange?.(canPublish);
    return () => {
      onCanPublishChange?.(false);
    };
  }, [canPublish, onCanPublishChange]);

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: () => ensureSaved(),
      publish: () => publishNow(),
      reloadLatest: async () => {
        await reload();
      },
      forceKeepMine: async () => saveNow(true),
      canPublish: () => canPublish,
      disabledReason: () => disabledReason ?? null,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, ensureSaved, saveNow, reload, publishNow, canPublish, disabledReason]);
}
