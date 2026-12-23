import { useEffect, useState } from 'react';

const MAX_WIDTH = 800;
const MAX_HEIGHT = 500;
const QUERY = `(max-width: ${MAX_WIDTH}px), (max-height: ${MAX_HEIGHT}px)`;

// Phones, upright or sideways; matches the CSS breakpoint.
export function useCompactStudio(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const query = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
    const sync = () =>
      setCompact(query ? query.matches : window.innerWidth <= MAX_WIDTH || window.innerHeight <= MAX_HEIGHT);
    sync();
    query?.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      query?.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);
  return compact;
}
