import { useCallback, useEffect, useState } from 'react';

export type DesiredOrientation = 'any' | 'portrait' | 'landscape' | 'adaptive';

export function useOrientationMismatch(desired: DesiredOrientation): boolean {
  const [mismatched, setMismatched] = useState(false);

  useEffect(() => {
    if (
      desired === 'any' ||
      desired === 'adaptive' ||
      typeof matchMedia !== 'function' ||
      !matchMedia('(pointer: coarse)').matches
    ) {
      setMismatched(false);
      return;
    }
    const query = matchMedia(`(orientation: ${desired})`);
    const update = () => setMismatched(!query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [desired]);

  return mismatched;
}

// "Play in portrait anyway": letterbox a landscape game, upright.
export function usePortraitLetterbox(
  rotateHint: boolean,
  desired: DesiredOrientation,
): { letterboxed: boolean; choose: () => void } {
  const [chosen, setChosen] = useState(false);
  useEffect(() => {
    if (!rotateHint) setChosen(false);
  }, [rotateHint]);
  const choose = useCallback(() => setChosen(true), []);
  return { letterboxed: chosen && rotateHint && desired === 'landscape', choose };
}
