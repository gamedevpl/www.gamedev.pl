import { useEffect, type MutableRefObject } from 'react';
import type { StudioV3EditHandle, StudioV3FlushOutcome } from './studioV3EditHandle.js';

export function useCodeSurfaceV3Handle(
  handleRef: MutableRefObject<StudioV3EditHandle | null> | undefined,
  deps: {
    flushPendingSaves: () => Promise<boolean>;
    deliver: () => Promise<void>;
    canDeliver: boolean;
    saveState: string;
  },
): void {
  const { flushPendingSaves, deliver, canDeliver, saveState } = deps;

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: async (): Promise<StudioV3FlushOutcome> => {
        if (saveState === 'clean' || saveState === 'saved') return 'ok';
        const ok = await flushPendingSaves();
        return ok ? 'ok' : 'error';
      },
      publish: async () => {
        await deliver();
      },
      canPublish: () => canDeliver,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, flushPendingSaves, deliver, canDeliver, saveState]);
}
