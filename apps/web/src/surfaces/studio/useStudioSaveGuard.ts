import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import type { StudioEditHandle } from './studioEditHandle.js';
import type { SaveGuardState } from './StudioSaveGuardDialog.js';

export function useStudioSaveGuard(isEditMode: boolean, editHandleRef: MutableRefObject<StudioEditHandle | null>) {
  const [saveGuard, setSaveGuard] = useState<SaveGuardState>(null);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const guardAndRun = useCallback(
    async (action: () => void) => {
      if (!isEditMode || !editHandleRef.current) {
        action();
        return;
      }
      const outcome = await editHandleRef.current.flushBeforeLeave();
      if (outcome === 'ok') {
        action();
        return;
      }
      pendingActionRef.current = action;
      setSaveGuard({ kind: outcome });
    },
    [isEditMode, editHandleRef],
  );

  const onStay = useCallback(() => {
    pendingActionRef.current = null;
    setSaveGuard(null);
  }, []);

  const onLeaveWithoutSaving = useCallback(() => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setSaveGuard(null);
    action?.();
  }, []);

  const onRetry = useCallback(() => {
    const action = pendingActionRef.current;
    if (!action) return;
    setSaveGuard({ kind: 'error', busy: true });
    void guardAndRun(() => {
      pendingActionRef.current = null;
      setSaveGuard(null);
      action();
    });
  }, [guardAndRun]);

  const onLoadLatest = useCallback(() => {
    const action = pendingActionRef.current;
    setSaveGuard({ kind: 'conflict', busy: true });
    void editHandleRef.current?.reloadLatest?.().finally(() => {
      pendingActionRef.current = null;
      setSaveGuard(null);
      action?.();
    });
  }, [editHandleRef]);

  const onKeepMine = useCallback(() => {
    const action = pendingActionRef.current;
    setSaveGuard({ kind: 'conflict', busy: true });
    void editHandleRef.current?.forceKeepMine?.().then((ok) => {
      if (!ok) {
        setSaveGuard({ kind: 'error' });
        return;
      }
      pendingActionRef.current = null;
      setSaveGuard(null);
      action?.();
    });
  }, [editHandleRef]);

  return { saveGuard, guardAndRun, onStay, onLeaveWithoutSaving, onRetry, onLoadLatest, onKeepMine };
}
