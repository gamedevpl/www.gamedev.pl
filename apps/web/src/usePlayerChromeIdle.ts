import { useCallback, useEffect, useMemo, useState, type FocusEvent } from 'react';

// Slower than a hover tooltip, quick enough to clear the playfield.
export const PLAYER_CHROME_IDLE_MS = 3200;

type PlayerChromeIdleOptions = {
  // An open menu or card inside the chrome keeps it shown.
  held?: boolean;
};

// Shared fade rules for player chrome: the /play bar, the embed HUD.
export function usePlayerChromeIdle({ held = false }: PlayerChromeIdleOptions = {}) {
  const [engaged, setEngaged] = useState(false);
  const [idle, setIdle] = useState(false);
  const [focused, setFocused] = useState(false);
  const [manuallyHidden, setManuallyHidden] = useState(false);

  const noteActivity = useCallback(() => {
    setEngaged(true);
  }, []);

  const reveal = useCallback(() => {
    setManuallyHidden(false);
    setEngaged(true);
    setIdle(false);
  }, []);

  const noteEnd = useCallback(() => {
    setEngaged(false);
    if (!manuallyHidden) setIdle(false);
  }, [manuallyHidden]);

  const hide = useCallback(() => {
    setManuallyHidden(true);
    setIdle(true);
  }, []);

  // Gated on first game input; focus in the chrome holds it shown.
  useEffect(() => {
    if (manuallyHidden || idle) return;
    if (!engaged || focused || held) {
      setIdle(false);
      return;
    }
    const timer = window.setTimeout(() => setIdle(true), PLAYER_CHROME_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [engaged, focused, held, idle, manuallyHidden]);

  // Spread on the chrome's root element.
  const focusProps = useMemo(
    () => ({
      onFocusCapture: () => setFocused(true),
      onBlurCapture: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      },
    }),
    [],
  );

  return { idle, setIdle, noteActivity, noteEnd, reveal, hide, focusProps };
}
