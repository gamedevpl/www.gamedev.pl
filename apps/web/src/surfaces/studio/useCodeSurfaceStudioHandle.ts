import { useEffect, type MutableRefObject } from 'react';
import type { StudioEditHandle, StudioFlushOutcome, StudioPublishResult } from './studioEditHandle.js';

export function useCodeSurfaceStudioHandle(
  handleRef: MutableRefObject<StudioEditHandle | null> | undefined,
  deps: {
    flushPendingSaves: () => Promise<boolean>;
    deliver: () => Promise<StudioPublishResult>;
    canDeliver: boolean;
    onCanPublishChange?: (can: boolean) => void;
  },
): void {
  const { flushPendingSaves, deliver, canDeliver, onCanPublishChange } = deps;

  useEffect(() => {
    onCanPublishChange?.(canDeliver);
    return () => {
      onCanPublishChange?.(false);
    };
  }, [canDeliver, onCanPublishChange]);

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: async (): Promise<StudioFlushOutcome> => {
        const ok = await flushPendingSaves();
        return ok ? 'ok' : 'error';
      },
      publish: () => deliver(),
      canPublish: () => canDeliver,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, flushPendingSaves, deliver, canDeliver]);
}
