import { useCallback, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { COLLAPSE_BELOW_PX, trackPointerDrag } from './useStudioPanelSplit.js';

const COLLAPSE_KEY = 'gdpl:studio-rail-collapsed';
const WIDTH_KEY = 'gdpl:studio-rail-width';
const PANEL_COLLAPSE_KEY = 'gdpl:studio-panel-collapsed';

export const RAIL_DEFAULT_PX = 240;
export const RAIL_MIN_PX = 190;
export const RAIL_MAX_PX = 420;
const STEP_PX = 24;

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable.
  }
}

function useStoredFlag(key: string): [boolean, (next: boolean) => void] {
  const [flag, setFlag] = useState(() => readStored(key) === '1');
  const update = useCallback(
    (next: boolean) => {
      setFlag(next);
      writeStored(key, next ? '1' : '0');
    },
    [key],
  );
  return [flag, update];
}

export function useStudioPanelCollapse() {
  return useStoredFlag(PANEL_COLLAPSE_KEY);
}

function clampRailWidth(value: number): number {
  return Math.min(RAIL_MAX_PX, Math.max(RAIL_MIN_PX, Math.round(value)));
}

export function useStudioRail() {
  const [railCollapsed, setRailCollapsed] = useStoredFlag(COLLAPSE_KEY);
  const [railWidth, setRailWidth] = useState(() => {
    const stored = Number(readStored(WIDTH_KEY));
    return stored > 0 ? clampRailWidth(stored) : RAIL_DEFAULT_PX;
  });
  const [railDragging, setRailDragging] = useState(false);

  const updateWidth = useCallback((next: number) => {
    const clamped = clampRailWidth(next);
    setRailWidth(clamped);
    writeStored(WIDTH_KEY, String(clamped));
  }, []);

  const toggleRail = useCallback(() => setRailCollapsed(!railCollapsed), [railCollapsed, setRailCollapsed]);

  const onRailPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const left = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    setRailDragging(true);
    const stop = trackPointerDrag(
      (clientX) => {
        const width = clientX - left;
        if (width < COLLAPSE_BELOW_PX) {
          stop();
          setRailCollapsed(true);
          return;
        }
        updateWidth(width);
      },
      () => setRailDragging(false),
    );
  };

  const onRailKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next =
      event.key === 'ArrowLeft'
        ? railWidth - STEP_PX
        : event.key === 'ArrowRight'
          ? railWidth + STEP_PX
          : event.key === 'Home'
            ? RAIL_DEFAULT_PX
            : null;
    if (next === null) return;
    event.preventDefault();
    updateWidth(next);
  };

  const resetRailWidth = () => updateWidth(RAIL_DEFAULT_PX);

  return { railCollapsed, railWidth, railDragging, toggleRail, onRailPointerDown, onRailKeyDown, resetRailWidth };
}
