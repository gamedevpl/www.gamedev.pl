import type { StudioMenuSignal } from './studioMenuSignals.js';
import './studio-menu-badge.css';

const MAX_SHOWN = 9;

// The amber mark after a menu label; screen readers get the reason.
export function StudioMenuBadge({ signal }: { signal: StudioMenuSignal | undefined }) {
  if (!signal) return null;
  const { count, text } = signal;
  return (
    <>
      <span
        className={`studio-menu-badge${count ? ' is-count' : ''}`}
        data-testid="studio-menu-badge"
        aria-hidden="true"
      >
        {count ? (count > MAX_SHOWN ? `${MAX_SHOWN}+` : count) : null}
      </span>
      <span className="studio-sr-only">{`. ${text}`}</span>
    </>
  );
}
