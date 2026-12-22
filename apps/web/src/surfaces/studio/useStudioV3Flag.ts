import type { User } from '../../AuthContext.js';

const LOCAL_OVERRIDE_KEY = 'gdpl:studio-v3';

// Studio v3 rollout gate: server flag, operator, or local override.
export function isStudioV3Enabled(user: User | null): boolean {
  if (user?.studioRedesign === true || user?.admin === true) return true;
  if (typeof window === 'undefined') return false;
  try {
    const query = new URLSearchParams(window.location.search).get('studioV3');
    if (query === '1') return true;
    if (query === '0') return false;
    return window.localStorage.getItem(LOCAL_OVERRIDE_KEY) === '1';
  } catch {
    return false;
  }
}
