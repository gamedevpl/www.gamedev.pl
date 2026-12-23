import { useEffect, useSyncExternalStore } from 'react';
import { myReviews, type Proposal } from './proposalsApi.js';

// Player proposals waiting for this creator, counted per game slug.
type PendingReviews = ReadonlyMap<string, number>;

const NONE: PendingReviews = new Map();
let proposals: readonly Proposal[] = [];
let counts: PendingReviews = NONE;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notePendingReviews(next: readonly Proposal[]): void {
  proposals = next;
  const bySlug = new Map<string, number>();
  for (const one of next) {
    if (one.state === 'in_review') bySlug.set(one.targetSlug, (bySlug.get(one.targetSlug) ?? 0) + 1);
  }
  counts = bySlug.size > 0 ? bySlug : NONE;
  listeners.forEach((listener) => listener());
}

export async function loadPendingReviews(): Promise<Proposal[]> {
  const all = await myReviews();
  notePendingReviews(all);
  return all;
}

export function noteReviewChanged(updated: Proposal): void {
  notePendingReviews(proposals.map((one) => (one.id === updated.id ? updated : one)));
}

export function usePendingReviews(): PendingReviews {
  return useSyncExternalStore(subscribe, () => counts);
}

export function useLoadPendingReviews(uid: string | undefined): void {
  useEffect(() => {
    notePendingReviews([]);
    if (!uid) return undefined;
    let cancelled = false;
    myReviews()
      .then((all) => {
        if (!cancelled) notePendingReviews(all);
      })
      // The count is a hint; the game's Overview reports the failure.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid]);
}
