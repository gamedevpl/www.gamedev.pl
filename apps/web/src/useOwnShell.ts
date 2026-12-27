import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { isFromGameFrame } from './frameMessage.js';
import { postGameHostMessage } from './gamePlayer.js';
import { hasFreshTap, readSiteMenu, runSiteMenuItem } from './siteMenuMirror.js';

// Silence after which the standard bar comes back.
export const OWN_SHELL_LAPSE_MS = 7000;
const CHECK_MS = 1000;
// One tap closes the menu, then reaches the game's button.
const SAME_TAP_MS = 500;

export interface OwnShell {
  // True while the game reports its own menu button on screen.
  active: boolean;
  // The game draws the menu rows too, so only forms open here.
  drawsMenu: boolean;
  // The server's approval arrives with the loaded game.
  setApproved: (approved: boolean) => void;
}

// An approved game draws the menu button; see docs/own-shell.md.
export function useOwnShell(options: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  // Something only the standard bar offers is needed now.
  barNeeded: boolean;
  onLapse: () => void;
}): OwnShell {
  const { frameRef, menuRef, menuOpen, setMenuOpen, barNeeded, onLapse } = options;
  const [approved, setApproved] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [ownMenu, setOwnMenu] = useState(false);
  const active = approved && reporting && !barNeeded;

  const menuOpenRef = useRef(menuOpen);
  const menuClosedAtRef = useRef(0);
  if (menuOpenRef.current && !menuOpen) menuClosedAtRef.current = Date.now();
  menuOpenRef.current = menuOpen;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onLapseRef = useRef(onLapse);
  onLapseRef.current = onLapse;

  useEffect(() => {
    if (!approved) return;
    let lastReportAt = 0;
    let sentMenu = '';
    const offer = () => {
      const menu = readSiteMenu(menuRef.current);
      sentMenu = JSON.stringify(menu);
      postGameHostMessage(frameRef.current, { type: 'own-shell', ...(menu ? { menu } : {}) });
    };
    // Labels change while the game shows them: votes, sound, a copied link.
    const refresh = () => {
      if (activeRef.current && JSON.stringify(readSiteMenu(menuRef.current)) !== sentMenu) offer();
    };
    const observer = new MutationObserver(refresh);
    const stage = (menuRef.current ?? frameRef.current)?.closest('.stage');
    if (stage) observer.observe(stage, { subtree: true, childList: true, characterData: true, attributes: true });
    const onMessage = (event: MessageEvent) => {
      if (!isFromGameFrame(event, frameRef.current)) return;
      const data = event.data as {
        source?: string;
        type?: string;
        visible?: unknown;
        menu?: unknown;
        id?: unknown;
      } | null;
      if (data?.source !== 'gdpl-player') return;
      if (data.type === 'own-shell') {
        lastReportAt = Date.now();
        setReporting(data.visible === true);
        setOwnMenu(data.visible === true && data.menu === true);
      } else if (data.type === 'site-action' && activeRef.current && typeof data.id === 'string') {
        const { id } = data;
        void hasFreshTap()
          .then((tapped) => tapped && activeRef.current && runSiteMenuItem(menuRef.current, id))
          .then((form) => {
            if (form) setMenuOpen(true);
          });
      } else if (data.type === 'site-menu' && activeRef.current) {
        const sameTap = Date.now() - menuClosedAtRef.current < SAME_TAP_MS;
        const open = !menuOpenRef.current && !sameTap;
        // A game may register its languages long after load.
        if (open) postGameHostMessage(frameRef.current, { type: 'hello' });
        setMenuOpen(open);
      }
    };
    // A hidden tab draws no frames, so its silence proves nothing.
    const onVisibility = () => {
      if (!document.hidden) lastReportAt = Date.now();
    };
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      refresh();
      if (Date.now() - lastReportAt < OWN_SHELL_LAPSE_MS) return;
      setReporting(false);
      setOwnMenu(false);
      offer();
    }, CHECK_MS);
    offer();
    window.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
      window.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      setReporting(false);
    };
  }, [approved, frameRef, menuRef, setMenuOpen]);

  const wasActiveRef = useRef(false);
  useEffect(() => {
    if (wasActiveRef.current && !active) onLapseRef.current();
    // The bar hides with focus on it; keys belong to the game.
    if (!wasActiveRef.current && active) focusGame(frameRef);
    wasActiveRef.current = active;
  }, [active, frameRef]);

  // The menu opened from inside the frame, so focus has to follow.
  useEffect(() => {
    if (!active || !menuOpen) return;
    const menu = menuRef.current;
    menu?.querySelector<HTMLElement>('.theater-menu-item')?.focus();
    return () => {
      // WebKit drops focus to the body once the menu hides.
      const focused = document.activeElement;
      if (!focused || focused === document.body || menu?.contains(focused)) focusGame(frameRef);
    };
  }, [active, menuOpen, menuRef, frameRef]);

  const drawsMenu = active && ownMenu;
  return { active, drawsMenu, setApproved: useCallback((next: boolean) => setApproved(next), []) };
}

function focusGame(frameRef: RefObject<HTMLIFrameElement | null>): void {
  frameRef.current?.focus();
  frameRef.current?.contentWindow?.focus();
}
