import { useCallback, useRef, useState, type RefObject } from 'react';
import type { GamePublisherIdentity } from '@gamedevpl/contract';

export interface PublisherCard {
  publisher: GamePublisherIdentity | null;
  open: boolean;
  show: () => void;
  close: () => void;
  // Closes the card when open; true means the key press was handled.
  closeIfOpen: () => boolean;
  // A slug-sourced theater learns the publisher once the game loads.
  setLoaded: (publisher: GamePublisherIdentity | null) => void;
}

// Publisher card state; closing hands focus back to the game.
export function usePublisherCard(
  declared: GamePublisherIdentity | null,
  frameRef: RefObject<HTMLIFrameElement | null>,
  onShow: () => void,
): PublisherCard {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<GamePublisherIdentity | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const close = useCallback(() => {
    setOpen(false);
    frameRef.current?.contentWindow?.focus();
  }, [frameRef]);
  const closeIfOpen = useCallback(() => {
    if (!openRef.current) return false;
    close();
    return true;
  }, [close]);
  const show = useCallback(() => {
    onShow();
    setOpen(true);
  }, [onShow]);
  return { publisher: declared ?? loaded, open, show, close, closeIfOpen, setLoaded };
}
