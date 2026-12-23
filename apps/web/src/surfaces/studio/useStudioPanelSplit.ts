import { useCallback, useEffect, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { StudioMode } from '@gamedevpl/contract';
import type { StudioEditSubTab } from './studioEditHandle.js';

export type StudioSplitBucket = 'build' | 'params' | 'board' | 'code';

const DEFAULTS: Record<StudioSplitBucket, number> = {
  build: 400,
  params: 400,
  board: 560,
  code: 420,
};

const MIN_RIGHT_PX = 280;
const SPLITTER_PX = 12;
const STEP_PX = 24;

function minStageWidthFor(bucket: StudioSplitBucket): number {
  if (bucket === 'code') return 480;
  return bucket === 'board' ? 340 : 320;
}

export function clampRightWidthForContainer(
  candidate: number,
  bucket: StudioSplitBucket,
  containerWidth: number,
): number {
  const rounded = Math.round(candidate);
  if (containerWidth <= 0) return Math.max(MIN_RIGHT_PX, rounded);
  const maxRight = Math.max(0, Math.floor(containerWidth - minStageWidthFor(bucket) - SPLITTER_PX));
  const minRight = Math.min(MIN_RIGHT_PX, maxRight);
  return Math.min(maxRight, Math.max(minRight, rounded));
}

function storageKey(bucket: StudioSplitBucket): string {
  // In Code the right side is the game, no longer the editor.
  return `gdpl:studio-split:${bucket === 'code' ? 'code-preview' : bucket}`;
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
  if (mode === 'code') return 'code';
  if (mode === 'edit') return subTab;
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
    board: readStoredWidth('board'),
    code: readStoredWidth('code'),
  }));
  const [containerWidth, setContainerWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const nextWidth = Math.round(el.getBoundingClientRect().width);
      setContainerWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef, mode, editSubTab]);

  const clampRightWidth = useCallback(
    (candidate: number, targetBucket: StudioSplitBucket, explicitWidth?: number): number => {
      const liveWidth = explicitWidth ?? (containerRef.current?.getBoundingClientRect().width || containerWidth);
      return clampRightWidthForContainer(candidate, targetBucket, liveWidth);
    },
    [containerRef, containerWidth],
  );

  const updateBucket = useCallback(
    (targetBucket: StudioSplitBucket, next: number, explicitWidth?: number) => {
      const clamped = clampRightWidth(next, targetBucket, explicitWidth);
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
      setDragging(true);
      const stop = trackPointerDrag(
        (clientX) => {
          const rect = container.getBoundingClientRect();
          const rightWidth = rect.right - clientX;
          if (rightWidth < COLLAPSE_BELOW_PX && bucket !== 'code') {
            stop();
            onCollapse();
            return;
          }
          updateBucket(bucket, rightWidth, rect.width);
        },
        () => setDragging(false),
      );
    },
    [bucket, containerRef, onCollapse, updateBucket],
  );

  const currentWidth = bucket ? clampRightWidthForContainer(widths[bucket], bucket, containerWidth) : null;
  const isCustomWidth = bucket !== null && widths[bucket] !== DEFAULTS[bucket];

  const resetCurrentSplit = useCallback(() => {
    if (!bucket) return;
    setWidths((prev) => ({ ...prev, [bucket]: DEFAULTS[bucket] }));
    writeStoredWidth(bucket, DEFAULTS[bucket]);
  }, [bucket]);

  const onSplitterKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!bucket || currentWidth === null) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        updateBucket(bucket, currentWidth + STEP_PX);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        updateBucket(bucket, currentWidth - STEP_PX);
      } else if (event.key === 'Home') {
        event.preventDefault();
        resetCurrentSplit();
      }
    },
    [bucket, currentWidth, resetCurrentSplit, updateBucket],
  );

  useEffect(() => () => document.body.classList.remove('studio-resizing'), []);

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
