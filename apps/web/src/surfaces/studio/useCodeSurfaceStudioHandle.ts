import { useEffect, type MutableRefObject } from 'react';
import { formatBuildTag } from '../../buildBarModel.js';
import type { StudioEditHandle, StudioFlushOutcome, StudioPublishResult } from './studioEditHandle.js';

export function useCodeSurfaceStudioHandle(
  handleRef: MutableRefObject<StudioEditHandle | null> | undefined,
  deps: {
    flushPendingSaves: () => Promise<boolean>;
    deliver: () => Promise<StudioPublishResult>;
    canDeliver: boolean;
    changedPaths?: string[];
    baseVersion?: string | null;
    disabledReason?: string | null;
    onCanPublishChange?: (can: boolean) => void;
    onDisabledReasonChange?: (reason: string | null) => void;
  },
): void {
  const {
    flushPendingSaves,
    deliver,
    canDeliver,
    changedPaths,
    baseVersion,
    disabledReason,
    onCanPublishChange,
    onDisabledReasonChange,
  } = deps;

  useEffect(() => {
    onCanPublishChange?.(canDeliver);
    return () => {
      onCanPublishChange?.(false);
    };
  }, [canDeliver, onCanPublishChange]);

  useEffect(() => {
    onDisabledReasonChange?.(disabledReason ?? null);
    return () => {
      onDisabledReasonChange?.(null);
    };
  }, [disabledReason, onDisabledReasonChange]);

  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      flushBeforeLeave: async (): Promise<StudioFlushOutcome> => {
        const ok = await flushPendingSaves();
        return ok ? 'ok' : 'error';
      },
      publish: () => deliver(),
      canPublish: () => canDeliver,
      disabledReason: () => disabledReason ?? null,
      describeChanges: () => ({
        versionTag: formatBuildTag(baseVersion ?? null),
        items: changedPaths ?? [],
      }),
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, flushPendingSaves, deliver, canDeliver, changedPaths, baseVersion, disabledReason]);
}
