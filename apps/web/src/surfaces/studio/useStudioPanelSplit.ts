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

const RAIL_COLLAPSE_KEY = 'gdpl:studio-rail-collapsed';

export function useStudioRailCollapse() {
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(RAIL_COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleRail = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(RAIL_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // Storage unavailable.
      }
      return next;
    });
  }, []);
  return { railCollapsed, toggleRail };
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
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  mode: StudioMode;
  editSubTab: StudioEditSubTab;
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
      document.body.classList.add('studio-resizing');

      const onMove = (moveEvent: globalThis.PointerEvent) => {
        const rightWidth = rect.right - moveEvent.clientX;
        updateBucket(bucket, rightWidth);
      };
      const onUp = () => {
        setDragging(false);
        document.body.classList.remove('studio-resizing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [bucket, containerRef, updateBucket],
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
