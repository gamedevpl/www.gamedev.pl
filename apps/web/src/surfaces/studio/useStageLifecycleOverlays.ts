import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { postGameHostMessage } from '../../gamePlayer.js';

const VERSION_READY_MS = 3500;
const FRAME_LOAD_FALLBACK_MS = 2500;

export function useStageLifecycleOverlays({
  frameRef,
  shownHtml,
  stageHidden,
  idle,
}: {
  frameRef: MutableRefObject<HTMLIFrameElement | null>;
  shownHtml: string | null;
  stageHidden: boolean;
  idle: boolean;
}) {
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [versionReady, setVersionReady] = useState(false);
  const readyTimerRef = useRef<number | null>(null);
  const wasHiddenRef = useRef(stageHidden);

  useEffect(() => {
    setFrameLoaded(false);
    if (!shownHtml) return undefined;
    const timer = window.setTimeout(() => setFrameLoaded(true), FRAME_LOAD_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [shownHtml]);

  const onFrameLoad = useCallback(() => {
    setFrameLoaded(true);
    // A new document starts running; hold it while Manage hides it.
    if (stageHidden) postGameHostMessage(frameRef.current, { type: 'pause' });
  }, [stageHidden, frameRef]);

  // Load can beat the message port, so pause on whichever comes last.
  useEffect(() => {
    if (!stageHidden) return undefined;
    const onReady = (event: MessageEvent) => {
      if (event.data?.type !== 'gdpl-document-ready') return;
      if (!event.source || event.source !== frameRef.current?.contentWindow) return;
      postGameHostMessage(frameRef.current, { type: 'pause' });
    };
    window.addEventListener('message', onReady);
    return () => window.removeEventListener('message', onReady);
  }, [stageHidden, frameRef]);

  // Pause the running game when hidden in Manage and resume when returning.
  useEffect(() => {
    if (stageHidden) {
      wasHiddenRef.current = true;
      postGameHostMessage(frameRef.current, { type: 'pause' });
      return;
    }
    if (wasHiddenRef.current) {
      wasHiddenRef.current = false;
      if (!idle) postGameHostMessage(frameRef.current, { type: 'resume' });
    }
  }, [stageHidden, idle, frameRef]);

  const announceNewVersion = useCallback(() => {
    setVersionReady(true);
    if (readyTimerRef.current !== null) window.clearTimeout(readyTimerRef.current);
    readyTimerRef.current = window.setTimeout(() => {
      setVersionReady(false);
      readyTimerRef.current = null;
    }, VERSION_READY_MS);
  }, []);

  useEffect(
    () => () => {
      if (readyTimerRef.current !== null) window.clearTimeout(readyTimerRef.current);
    },
    [],
  );

  return { frameLoaded, onFrameLoad, versionReady, announceNewVersion };
}
