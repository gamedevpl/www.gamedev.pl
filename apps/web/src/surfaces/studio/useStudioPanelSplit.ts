import { useCallback, useEffect, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { StudioMode } from '@gamedevpl/contract';
import type { StudioEditSubTab } from './studioEditHandle.js';

export type StudioSplitBucket = 'build' | 'params' | 'code';

const DEFAULTS: Record<StudioSplitBucket, number> = {
  build: 390,
  params: 360,
  code: 560,
};

const MIN_RIGHT_PX = 280;
const MIN_STAGE_PX = 320;
const STEP_PX = 24;

function storageKey(bucket: StudioSplitBucket): string {
  return `gdpl:studio-split:${bucket}`;
}

function readStoredWidth(bucket: StudioSplitBucket): number {
  try {
    const raw = window.localStorage.getItem(storageKey(bucket));
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed >= MIN_RIGHT_PX ? parsed : DEFAULTS[bucket];
  } catch {
    return DEFAULTS[bucket];
  }
}

function writeStoredWidth(bucket: StudioSplitBucket, value: number) {
  try {
    window.localStorage.setItem(storageKey(bucket), String(Math.round(value)));
  } catch {
    // Storage unavailable.
  }
}

// Dragging a panel narrower than this collapses it.
export const COLLAPSE_BELOW_PX = 150;

export function trackPointerDrag(onMove: (clientX: number) => void, onEnd: () => void): () => void {
  document.body.classList.add('studio-resizing');
  const handleMove = (event: globalThis.PointerEvent) => onMove(event.clientX);
  const stop = () => {
    document.body.classList.remove('studio-resizing');
    window.removeEventListener('pointermove', handleMove);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    onEnd();
  };
  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  return stop;
}

export function splitBucketFor(mode: StudioMode, subTab: StudioEditSubTab): StudioSplitBucket | null {
  if (mode === 'build') return 'build';
  if (mode === 'edit') return subTab === 'params' ? 'params' : 'code';
  return null;
}

export function useStudioPanelSplit({
  containerRef,
  mode,
  editSubTab,
  onCollapse,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  mode: StudioMode;
  editSubTab: StudioEditSubTab;
  onCollapse: () => void;
}) {
  const bucket = splitBucketFor(mode, editSubTab);
  const [widths, setWidths] = useState<Record<StudioSplitBucket, number>>(() => ({
    build: readStoredWidth('build'),
    params: readStoredWidth('params'),
    code: readStoredWidth('code'),
  }));
  const [dragging, setDragging] = useState(false);

  const clampRightWidth = useCallback(
    (candidate: number, targetBucket: StudioSplitBucket): number => {
      const containerWidth = containerRef.current?.getBoundingClientRect().width ?? 0;
      if (containerWidth <= MIN_STAGE_PX + MIN_RIGHT_PX) return DEFAULTS[targetBucket];
      const maxRight = Math.max(MIN_RIGHT_PX, containerWidth - MIN_STAGE_PX);
      return Math.min(maxRight, Math.max(MIN_RIGHT_PX, Math.round(candidate)));
    },
    [containerRef],
  );

  const updateBucket = useCallback(
    (targetBucket: StudioSplitBucket, next: number) => {
      const clamped = clampRightWidth(next, targetBucket);
      setWidths((prev) => ({ ...prev, [targetBucket]: clamped }));
      writeStoredWidth(targetBucket, clamped);
    },
    [clampRightWidth],
  );

  const onSplitterPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!bucket || event.button !== 0) return;
      const container = containerRef.current;
      if (!container) return;
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      setDragging(true);
      const stop = trackPointerDrag(
        (clientX) => {
          const rightWidth = rect.right - clientX;
          if (rightWidth < COLLAPSE_BELOW_PX) {
            stop();
            onCollapse();
            return;
          }
          updateBucket(bucket, rightWidth);
        },
        () => setDragging(false),
      );
    },
    [bucket, containerRef, onCollapse, updateBucket],
  );

  const onSplitterKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!bucket) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        updateBucket(bucket, widths[bucket] + STEP_PX);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        updateBucket(bucket, widths[bucket] - STEP_PX);
      } else if (event.key === 'Home') {
        event.preventDefault();
        updateBucket(bucket, DEFAULTS[bucket]);
      }
    },
    [bucket, widths, updateBucket],
  );

  const resetCurrentSplit = useCallback(() => {
    if (!bucket) return;
    updateBucket(bucket, DEFAULTS[bucket]);
  }, [bucket, updateBucket]);

  useEffect(() => () => document.body.classList.remove('studio-resizing'), []);

  const currentWidth = bucket ? widths[bucket] : null;
  const isCustomWidth = bucket !== null && widths[bucket] !== DEFAULTS[bucket];

  return {
    bucket,
    currentWidth,
    isCustomWidth,
    dragging,
    onSplitterPointerDown,
    onSplitterKeyDown,
    resetCurrentSplit,
  };
}
