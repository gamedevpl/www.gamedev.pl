import { stageCodeSurfaceFile } from './codeSurfaceApi.js';
import { getCodeSurfaceSessionState, setCodeSurfaceSessionState } from './codeSurfaceSessionState.js';

export type TrackedAutosave = { promise: Promise<boolean>; seq: number };

// Writes selected file, drafts, and unsaved paths into session storage.
export function persistCodeSurfaceSession(
  slug: string,
  selected: string | null,
  drafts: Record<string, string>,
  failedPaths: ReadonlySet<string>,
  timerPaths: Iterable<string>,
  savingPaths: Iterable<string>,
): void {
  const unsavedPaths = Array.from(new Set([...failedPaths, ...timerPaths, ...savingPaths])).filter(
    (path) => drafts[path] !== undefined,
  );
  setCodeSurfaceSessionState(slug, {
    selected,
    drafts,
    unsavedPaths,
    editorStates: getCodeSurfaceSessionState(slug)?.editorStates,
  });
}

// Flushes pending timers on unmount and clears unsaved flags only on success.
export function flushCodeSurfaceTimersOnUnmount(
  slug: string,
  timers: Map<string, number>,
  drafts: Record<string, string>,
): void {
  timers.forEach((timer, path) => {
    window.clearTimeout(timer);
    const draft = drafts[path];
    if (draft === undefined) return;
    stageCodeSurfaceFile(slug, path, draft, { rebuild: false })
      .then(() => {
        const current = getCodeSurfaceSessionState(slug);
        if (!current || current.drafts[path] !== draft) return;
        const remaining = (current.unsavedPaths ?? []).filter((entry) => entry !== path);
        setCodeSurfaceSessionState(slug, { ...current, unsavedPaths: remaining });
      })
      .catch(() => {});
  });
  timers.clear();
}

// Sends keepalive saves for pending timers when the page hides.
export function flushCodeSurfaceTimersOnHide(
  slug: string,
  timers: Map<string, number>,
  drafts: Record<string, string>,
): void {
  if (document.visibilityState !== 'hidden') return;
  timers.forEach((_timer, path) => {
    const draft = drafts[path];
    if (draft !== undefined)
      stageCodeSurfaceFile(slug, path, draft, { rebuild: false, keepalive: true }).catch(() => {});
  });
}

// Waits for active saves, retries failed paths, and flushes pending timers.
export async function flushCodeSurfaceSaveQueue({
  savingPromises,
  discardedUpToSeq,
  failedPaths,
  saveTimers,
  draftsRef,
  runAutosave,
}: {
  savingPromises: Map<string, TrackedAutosave>;
  discardedUpToSeq: number;
  failedPaths: Set<string>;
  saveTimers: Map<string, number>;
  draftsRef: { current: Record<string, string> };
  runAutosave: (path: string, value: string) => Promise<boolean>;
}): Promise<boolean> {
  const inFlight = Array.from(savingPromises.values())
    .filter((entry) => entry.seq > discardedUpToSeq)
    .map((entry) => entry.promise);
  if (inFlight.length > 0) await Promise.all(inFlight);
  for (const path of Array.from(failedPaths)) {
    if (draftsRef.current[path] === undefined) failedPaths.delete(path);
  }
  const toSave = new Set<string>(failedPaths);
  for (const [path, timer] of saveTimers.entries()) {
    window.clearTimeout(timer);
    toSave.add(path);
  }
  saveTimers.clear();
  const paths = Array.from(toSave).filter((path) => draftsRef.current[path] !== undefined);
  if (paths.length > 0) {
    const results = await Promise.all(paths.map((path) => runAutosave(path, draftsRef.current[path] ?? '')));
    if (!results.every(Boolean)) return false;
  }
  return failedPaths.size === 0 && saveTimers.size === 0;
}

// Clears failed/in-flight autosave state up to the discard cutoff sequence.
export function clearAutosavesUpToCutoff(
  cutoff: number,
  discardedUpToSeqRef: { current: number },
  failedPaths: Set<string>,
  savingPromises: Map<string, TrackedAutosave>,
): void {
  discardedUpToSeqRef.current = Math.max(discardedUpToSeqRef.current, cutoff);
  failedPaths.clear();
  for (const [path, entry] of savingPromises.entries()) {
    if (entry.seq <= cutoff) savingPromises.delete(path);
  }
}

// Cancels all pending autosave and preview timers before discard.
export function cancelPendingCodeTimers(
  saveTimers: Map<string, number>,
  previewTimerRef: { current: number | null },
): void {
  saveTimers.forEach((timer) => window.clearTimeout(timer));
  saveTimers.clear();
  if (previewTimerRef.current !== null) {
    window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = null;
  }
}
