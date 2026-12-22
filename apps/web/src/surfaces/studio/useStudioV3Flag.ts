import type { User } from '../../AuthContext.js';

const LOCAL_OVERRIDE_KEY = 'gdpl:studio-v3';
const SESSION_OVERRIDE_KEY = 'gdpl:studio-v3-session';

// Explicit query or storage override beats server/operator flag.
export function isStudioV3Enabled(user: User | null): boolean {
  if (typeof window !== 'undefined') {
    try {
      const query = new URLSearchParams(window.location.search).get('studioV3');
      if (query === '1' || query === '0') {
        window.sessionStorage.setItem(SESSION_OVERRIDE_KEY, query);
        return query === '1';
      }
      if (query === 'clear') window.sessionStorage.removeItem(SESSION_OVERRIDE_KEY);
      const session = window.sessionStorage.getItem(SESSION_OVERRIDE_KEY);
      if (session === '1' || session === '0') return session === '1';
      const stored = window.localStorage.getItem(LOCAL_OVERRIDE_KEY);
      if (stored === '1' || stored === '0') return stored === '1';
    } catch {
      // Storage may be blocked in sandboxed frames.
    }
  }
  return user?.studioRedesign === true || user?.admin === true;
}
