import { useEffect, useState, type RefObject } from 'react';

// Browser bars can cover the layout viewport; fit the visible part.
export function useTheaterVisualViewport(enabled: boolean, rootRef: RefObject<HTMLElement | null>): boolean {
  const [tracked, setTracked] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setTracked(false);
      return;
    }
    const viewport = window.visualViewport;
    const root = rootRef.current;
    if (!viewport || !root) return;

    const sync = () => {
      root.style.setProperty('--theater-visual-height', `${viewport.height}px`);
      root.style.setProperty('--theater-visual-top', `${viewport.offsetTop}px`);
    };

    sync();
    setTracked(true);
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      root.style.removeProperty('--theater-visual-height');
      root.style.removeProperty('--theater-visual-top');
    };
  }, [enabled, rootRef]);
  return tracked;
}
