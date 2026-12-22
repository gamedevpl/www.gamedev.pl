import { useEffect, useRef } from 'react';
import type { BackdropFacing } from './sensing.js';

// Kept apart so swapping the MediaStream never remounts the iframe.
export function BackdropVideo({ stream, facing }: { stream: MediaStream; facing: BackdropFacing }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    // Muted and playsInline let iOS autoplay without a second gesture.
    void video.play().catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={videoRef}
      className={`theater-camera-backdrop${facing === 'user' ? ' is-mirrored' : ''}`}
      autoPlay
      muted
      playsInline
      disablePictureInPicture
      aria-hidden="true"
    />
  );
}
