import { useEffect, useState } from 'react';
import { checkHandleAvailability, type HandleClaimError } from './creatorProfileApi.js';

export const HANDLE_PATTERN = /^[a-z][a-z0-9_]{2,23}$/;

export function handleCooldownRemainingDays(handleChangedAt?: string | null, nowMs = Date.now()): number {
  if (!handleChangedAt) return 0;
  const changedMs = Date.parse(handleChangedAt);
  if (!Number.isFinite(changedMs)) return 0;
  const remainingMs = changedMs + 30 * 24 * 60 * 60 * 1000 - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / (24 * 60 * 60 * 1000)) : 0;
}

export function useHandleAvailability(handleInput: string, currentHandle?: string | null) {
  const [availability, setAvailability] = useState<{ available: boolean; reason?: HandleClaimError } | null>(null);
  const [checkingAvailability, setCheckingAvailability] = useState(false);

  useEffect(() => {
    const trimmed = handleInput.trim().toLowerCase();
    if (!trimmed || (currentHandle && trimmed === currentHandle)) {
      setAvailability(null);
      setCheckingAvailability(false);
      return;
    }
    if (!HANDLE_PATTERN.test(trimmed)) {
      setAvailability({ available: false, reason: 'invalid' });
      setCheckingAvailability(false);
      return;
    }
    let cancelled = false;
    setCheckingAvailability(true);
    const timer = window.setTimeout(() => {
      void checkHandleAvailability(trimmed)
        .then((result) => {
          if (cancelled) return;
          setAvailability({ available: result.available, reason: result.reason });
          setCheckingAvailability(false);
        })
        .catch(() => {
          if (cancelled) return;
          setAvailability(null);
          setCheckingAvailability(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, currentHandle]);

  return { availability, checkingAvailability };
}
