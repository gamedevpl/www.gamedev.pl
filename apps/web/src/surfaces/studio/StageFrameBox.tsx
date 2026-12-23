import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { stageFrameScale } from './stageFrameScale.js';

// Beside the code, the preview is narrow, but this is no phone.
export function StageFrameBox({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(any-pointer: coarse)').matches;
      setScale(stageFrameScale(box.clientWidth, box.clientHeight, coarse));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const size = `${100 / scale}%`;
  return (
    <div ref={boxRef} className="studio-stage-frame">
      <div
        className="studio-stage-frame-scale"
        style={scale === 1 ? undefined : { width: size, height: size, transform: `scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  );
}
