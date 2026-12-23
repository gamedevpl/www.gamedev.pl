import { useCallback, useState } from 'react';

const KEY = 'gdpl:studio-panel-collapsed';

// Whether the chat and versions are folded; kept across games.
export function useStudioPanelCollapse(): [boolean, (next: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  const update = useCallback((next: boolean) => {
    setCollapsed(next);
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable.
    }
  }, []);
  return [collapsed, update];
}
