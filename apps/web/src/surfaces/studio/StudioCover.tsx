import { useEffect, useState, type CSSProperties } from 'react';
import { StudioIcon } from './StudioIcon.js';

function hueOf(title: string): number {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return hash;
}

export function StudioCover({
  title,
  src,
  className = '',
  number,
}: {
  title: string;
  src?: string;
  className?: string;
  // Tells apart versions that kept no picture.
  number?: number | null;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return (
    <span
      className={`studio-cover ${className}`.trim()}
      style={{ '--cover-hue': hueOf(title) } as CSSProperties}
      aria-hidden="true"
    >
      {src && !broken ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : number ? (
        <b>{number}</b>
      ) : (
        <StudioIcon name="gamepad" size={22} />
      )}
    </span>
  );
}
