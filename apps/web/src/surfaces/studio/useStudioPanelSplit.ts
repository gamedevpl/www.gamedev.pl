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
const SPLITTER_PX = 6;
const STEP_PX = 24;

function minStageWidthFor(bucket: StudioSplitBucket): number {
  return bucket === 'code' ? 340 : 320;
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
      document.body.classList.add('studio-resizing');

      const onMove = (moveEvent: globalThis.PointerEvent) => {
        const rect = container.getBoundingClientRect();
        updateBucket(bucket, rect.right - moveEvent.clientX, rect.width);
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
