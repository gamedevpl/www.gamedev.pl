import type { ReactElement } from 'react';
import { PixelIcon, type PixelIconName } from '../../PixelIcon.js';

type LineIconName = 'home' | 'grid' | 'restart' | 'dots' | 'link' | 'pin' | 'compare' | 'slide' | 'redo' | 'chart';
type FileIconName = 'folderPlus' | 'folderUp' | 'archive';
export type StudioIconName = PixelIconName | LineIconName | FileIconName;

// Line glyphs on a 24px grid; other names stay pixel glyphs.
const PATHS: Partial<Record<StudioIconName, ReactElement>> = {
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  restart: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5" />,
  dots: (
    <g fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </g>
  ),
  link: <path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />,
  pin: <path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />,
  compare: <path d="M12 3v18M4 6h5v12H4zM15 6h5v12h-5z" />,
  play: <path d="M7 4l13 8-13 8z" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" />,
  stop: <path d="M6 6h12v12H6z" fill="currentColor" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 18h2" />
    </>
  ),
  expand: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  collapse: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />,
  panel: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M14.5 5v14" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M4 16l5-5 4 4 3-3 4 4" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  arrowLeft: <path d="M15 5l-7 7 7 7" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  undo: <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  code: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" />,
  pencil: <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />,
  share: <path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  folder: <path d="M3.5 6h6l2 2.5h9V19h-17z" />,
  folderPlus: <path d="M3.5 6h6l2 2.5h9V19h-17zM12 11v5M9.5 13.5h5" />,
  folderUp: <path d="M3.5 6h6l2 2.5h9V19h-17zM12 16.5v-5M9.8 13.2l2.2-2.2 2.2 2.2" />,
  archive: <path d="M4 4h16v5H4zM5.5 9v11h13V9M10 13h4" />,
  slide: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />,
  download: <path d="M12 4v11M8 11l4 4 4-4M5 20h14" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
    </>
  ),
  flag: <path d="M6 21V4h11l-2 4 2 4H6" />,
  wrench: (
    <path d="M14.5 6.5a4 4 0 0 1 5-1l-3 3 .5 2 2 .5 3-3a4 4 0 0 1-5.5 5L9 19.5a2 2 0 0 1-3-3l7.5-7.5a4 4 0 0 1 1-2.5z" />
  ),
  sparkle: <path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.2z" />,
  chart: <path d="M5 20v-7M12 20V5M19 20v-10" />,
  signal: <path d="M12 4l9 16H3zM12 10v4.5M12 17v.5" />,
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.5 0 2-1 1.5-2.2-.6-1.5.3-2.8 2-2.8h2a3 3 0 0 0 3-3c0-5-3.8-9-8.5-9z" />
      <path d="M8 11h.01M11 8h.01M15 8.5h.01" />
    </>
  ),
  gamepad: (
    <>
      <rect x="3" y="7" width="18" height="11" rx="5.5" />
      <path d="M8 10.5v4M6 12.5h4M15.5 11.5h.01M17.5 13.5h.01" />
    </>
  ),
  rocket: <path d="M12 3c4 2.5 5 7 4 12H8C7 10 8 5.5 12 3zM8 13l-3 4h3M16 13l3 4h-3M10 18l2 3 2-3" />,
};

export function StudioIcon({
  name,
  size = 16,
  className,
  title,
}: {
  name: StudioIconName;
  size?: number;
  className?: string;
  title?: string;
}) {
  const path = PATHS[name];
  if (!path) return <PixelIcon name={name as PixelIconName} size={size} className={className} title={title} />;
  // Line glyphs read thinner than pixel ones at small sizes.
  const px = size < 16 ? size + 3 : size;
  return (
    <svg
      className={className}
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : 'presentation'}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      data-icon={name}
      focusable="false"
      style={{ display: 'inline-block', verticalAlign: '-0.2em', flex: 'none' }}
    >
      {title ? <title>{title}</title> : null}
      {path}
    </svg>
  );
}
