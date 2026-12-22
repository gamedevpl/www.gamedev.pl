import { useEffect, type MutableRefObject } from 'react';
import type { EditorDocumentSaveState } from './useEditorDocument.js';
import type { StudioV3EditHandle, StudioV3FlushOutcome } from './studioV3EditHandle.js';

export function useEditorV3Handle(
  handleRef: MutableRefObject<StudioV3EditHandle | null> | undefined,
  deps: {
    saveState: EditorDocumentSaveState;
    saveNow: (overwrite?: boolean) => Promise<boolean>;
    reload: () => Promise<void>;
    publishNow: () => Promise<void>;
    canPublish: boolean;
  },
): void {
  const { saveState, saveNow, reload, publishNow, canPublish } = deps;

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: async (): Promise<StudioV3FlushOutcome> => {
        if (saveState === 'conflict') return 'conflict';
        if (saveState === 'clean' || saveState === 'saved') return 'ok';
        const ok = await saveNow();
        if (ok) return 'ok';
        return 'error';
      },
      publish: async () => {
        await publishNow();
      },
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
