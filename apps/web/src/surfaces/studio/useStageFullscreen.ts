import { useCallback, useEffect, useState, type RefObject } from 'react';

// Full screen keeps the bar, so the way out stays visible.
export function useStageFullscreen(ref: RefObject<HTMLElement | null>, playing: boolean) {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(ref.current) && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [ref]);

  // The question after playing sits outside the stage.
  useEffect(() => {
    const stage = ref.current;
    if (!playing) return undefined;
    return () => {
      if (stage && document.fullscreenElement === stage) void document.exitFullscreen().catch(() => undefined);
    };
  }, [ref, playing]);

  const toggle = useCallback(() => {
    const change = document.fullscreenElement ? document.exitFullscreen() : ref.current?.requestFullscreen();
    void change?.catch(() => undefined);
  }, [ref]);

  return { fullscreen, toggleFullscreen: document.fullscreenEnabled ? toggle : undefined };
}
