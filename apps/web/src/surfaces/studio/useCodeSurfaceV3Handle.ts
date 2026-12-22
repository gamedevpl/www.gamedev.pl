import { useEffect, type MutableRefObject } from 'react';
import type { StudioV3EditHandle, StudioV3FlushOutcome, StudioV3PublishResult } from './studioV3EditHandle.js';

export function useCodeSurfaceV3Handle(
  handleRef: MutableRefObject<StudioV3EditHandle | null> | undefined,
  deps: {
    flushPendingSaves: () => Promise<boolean>;
    deliver: (recordClick?: boolean) => Promise<StudioV3PublishResult>;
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
      flushBeforeLeave: async (): Promise<StudioV3FlushOutcome> => {
        const ok = await flushPendingSaves();
        return ok ? 'ok' : 'error';
      },
      publish: () => deliver(false),
      canPublish: () => canDeliver,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, flushPendingSaves, deliver, canDeliver]);
}
