import { useEffect, type MutableRefObject } from 'react';
import { bindGameFrameReply, isFromGameFrame } from './frameMessage.js';
import type { LateImages } from './lateImages.js';
import { BRIDGE_NAMESPACE, PROTOCOL_VERSION } from './mp/protocol.js';

// The frame has no network, so the shell hands images in.
export function useLateImagesBridge(
  frameRef: MutableRefObject<HTMLIFrameElement | null>,
  late: LateImages | undefined,
): void {
  useEffect(() => {
    if (!late) return;
    let unsubscribe: (() => void) | undefined;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { ns?: unknown; t?: unknown } | null;
      if (data?.ns !== BRIDGE_NAMESPACE || data.t !== 'media:hello') return;
      if (!isFromGameFrame(event, frameRef.current)) return;
      const reply = bindGameFrameReply(frameRef.current);
      const send = (message: object) => reply({ ns: BRIDGE_NAMESPACE, v: PROTOCOL_VERSION, ...message });
      unsubscribe?.();
      unsubscribe = late.subscribe({
        image: ({ name, src }) => send({ t: 'media:image', name, src }),
        progress: ({ loaded, total }) => send({ t: 'media:progress', loaded, total: total ?? 0 }),
      });
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      unsubscribe?.();
    };
  }, [frameRef, late]);
}
