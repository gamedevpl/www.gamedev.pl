import { useCallback, useEffect, useState, type RefObject } from 'react';

type Options = {
  stageRef: RefObject<HTMLElement | null>;
  frameRef: RefObject<HTMLIFrameElement | null>;
  // False once play ends or its question opens.
  playing: boolean;
};

export function useStageFullscreen({ stageRef, frameRef, playing }: Options) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const sync = () => setActive(Boolean(stageRef.current) && document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [stageRef]);

  // The question after playing sits outside the stage.
  useEffect(() => {
    const stage = stageRef.current;
    if (!playing) return undefined;
    return () => {
      if (stage && document.fullscreenElement === stage) void document.exitFullscreen().catch(() => undefined);
    };
  }, [stageRef, playing]);

  const focusGame = useCallback(() => frameRef.current?.contentWindow?.focus(), [frameRef]);

  const toggle = useCallback(() => {
    const change = document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen();
    void change?.catch(() => undefined);
    // The next key press belongs to the game.
    window.setTimeout(focusGame, 100);
  }, [stageRef, focusGame]);

  return { can: Boolean(document.fullscreenEnabled), active, toggle, focusGame };
}
