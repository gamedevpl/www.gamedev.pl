import { useEffect, useState } from 'react';
import type { GameHealth } from '../../healthApi.js';
import { fetchStudioHealth } from '../../studioApi.js';

interface StudioHealthState {
  uid: string;
  rows: GameHealth[];
  // Null when the read failed.
  days: string[] | null;
  truncated: boolean;
}

// A new window keeps the old numbers until it loads.
export function useStudioHealth(uid: string | undefined, days: number) {
  const [state, setState] = useState<StudioHealthState | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void fetchStudioHealth(days)
      .catch(() => null)
      .then((health) => {
        if (cancelled) return;
        setState({
          uid,
          rows: health?.games ?? [],
          days: health?.days ?? null,
          truncated: health?.truncated ?? false,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [uid, days]);

  const current = state && state.uid === uid ? state : null;
  return {
    healthRows: current?.rows ?? [],
    healthDays: current ? current.days : [],
    truncated: current?.truncated ?? false,
    pending: Boolean(uid) && !current,
  };
}
