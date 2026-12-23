import { useCallback, useState } from 'react';

const PREFIX = 'gdpl:studio-dismissed:';

// A hint closed once stays closed in this browser.
export function useDismissed(id: string): [boolean, () => void] {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(PREFIX + id) === '1';
    } catch {
      return false;
    }
  });
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(PREFIX + id, '1');
    } catch {
      // Closed for this visit only.
    }
  }, [id]);
  return [dismissed, dismiss];
}
