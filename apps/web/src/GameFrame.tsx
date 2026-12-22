import { useCallback, useEffect, useLayoutEffect, useRef, type MutableRefObject } from 'react';
import i18n from './i18n/index.js';
import { prepareGameFrameDocument, useHostLoadTracking } from './frameMessage.js';
import { embedGameHtml, withGameLocale } from './gamePlayer.js';
import { usePreparedFrameDocument } from './frameAdapter.js';
import { FramePrompts } from './ImageExportPrompt.js';
import { useGamepadBridge } from './gamepad.js';

type GameFrameSource = { title: string; html: string; src?: never } | { title: string; src: string; html?: never };

type GameFrameProps = GameFrameSource & {
  frameRef?: MutableRefObject<HTMLIFrameElement | null>;
  embed?: boolean;
  autoFocus?: boolean;
  agentBridge?: string | null;
  language?: string | null;
  onFrameLoad?: () => void;
};

export function GameFrame(props: GameFrameProps) {
  const localRef = useRef<HTMLIFrameElement>(null);
  const iframeRef = props.frameRef ?? localRef;
  const localized = props.html == null ? undefined : withGameLocale(props.html, i18n.language, props.language);
  const srcDoc = localized !== undefined && props.embed ? embedGameHtml(localized, props.agentBridge) : localized;
  const prepared = usePreparedFrameDocument(srcDoc);
  const shownSource = prepared.source;
  useLayoutEffect(() => {
    const frame = iframeRef.current;
    if (frame && prepared.html !== undefined) return prepareGameFrameDocument(frame, prepared.nonce);
  }, [iframeRef, prepared]);

  const autoFocus = props.autoFocus ?? true;
  useGamepadBridge(iframeRef, autoFocus);
  // Hand focus to the game’s opaque window.
  const focusGame = useCallback(() => {
    if (!autoFocus) return;
    const frame = iframeRef.current;
    frame?.focus();
    // A later commit steals focus; opaque windows still accept `focus()`.
    frame?.contentWindow?.focus();
  }, [iframeRef, autoFocus]);

  const { onLoad, frameKey } = useHostLoadTracking(iframeRef, shownSource ?? props.src, focusGame);
  const { onFrameLoad } = props;
  const handleIframeLoad = useCallback(() => {
    onLoad();
    onFrameLoad?.();
  }, [onLoad, onFrameLoad]);

  useEffect(() => {
    const timer = setTimeout(focusGame, 100);
    return () => clearTimeout(timer);
  }, [shownSource, props.src, focusGame]);

  // No iframe before its first document: a blank load would count as navigation.
  if (props.src === undefined && prepared.html === undefined) return null;
  return (
    <>
      <FramePrompts frameRef={iframeRef} />
      <iframe
        key={frameKey}
        ref={iframeRef}
        className="game-frame"
        title={props.title}
        // Never add allow-same-origin or an allow list: docs/security-model.md.
        sandbox="allow-scripts allow-pointer-lock"
        src={props.src}
        srcDoc={prepared.html}
        onLoad={handleIframeLoad}
        onContextMenu={(event) => event.preventDefault()}
        tabIndex={autoFocus ? 0 : -1}
        width="100%"
        height="100%"
      />
    </>
  );
}
