import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StudioIcon } from './StudioIcon.js';

export const FULLSCREEN_BAR_IDLE_MS = 3200;

// Like the game page: no bar until the corner button asks.
function StudioFullscreenBar({ focusGame, children }: { focusGame: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const barRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const byKeyboardRef = useRef(false);

  useEffect(() => {
    if (!shown || hovered || focused) return undefined;
    const timer = window.setTimeout(() => setShown(false), FULLSCREEN_BAR_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [shown, hovered, focused]);

  useEffect(() => {
    if (!shown) return;
    // A mouse click keeps the keys in the game.
    if (byKeyboardRef.current) barRef.current?.querySelector('button')?.focus();
    else focusGame();
  }, [shown, focusGame]);

  if (!shown) {
    return (
      <button
        type="button"
        className="theater-reveal-btn"
        aria-label={t('player.showControls')}
        title={t('player.showControls')}
        data-testid="studio-fullscreen-reveal"
        onClick={(event) => {
          setHovered(false);
          setFocused(false);
          byKeyboardRef.current = event.detail === 0;
          setShown(true);
        }}
      >
        <StudioIcon name="chevronDown" size={18} />
      </button>
    );
  }
  return (
    <div
      ref={barRef}
      className="studio-fullscreen-bar"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      {children}
    </div>
  );
}

type TopBarProps = { fullscreen: { active: boolean; focusGame: () => void }; children: ReactNode };

export function StudioTopBar({ fullscreen, children }: TopBarProps) {
  if (!fullscreen.active) return children;
  return <StudioFullscreenBar focusGame={fullscreen.focusGame}>{children}</StudioFullscreenBar>;
}
