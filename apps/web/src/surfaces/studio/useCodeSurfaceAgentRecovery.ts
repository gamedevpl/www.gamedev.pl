import { useCallback, useEffect, useRef, useState } from 'react';
import type { CodeSurfaceSources } from './codeSurfaceApi.js';

// Preserves unsaved edits across platform agent lockouts without masking new files.
export function useCodeSurfaceAgentRecovery({
  sources,
  drafts,
  selected,
  clearDraftsForPaths,
  applyRestoredDraft,
  cancelSaveTimers,
}: {
  sources: CodeSurfaceSources | null;
  drafts: Record<string, string>;
  selected: string | null;
  clearDraftsForPaths: (paths: string[]) => void;
  applyRestoredDraft: (path: string, text: string) => void;
  cancelSaveTimers: () => void;
}) {
  const [heldDrafts, setHeldDrafts] = useState<Record<string, string>>({});
  const wasReadOnlyRef = useRef(false);

  const holdUnsavedDrafts = useCallback(
    (entries: Record<string, string>) => {
      const paths = Object.keys(entries);
      if (paths.length === 0) return;
      cancelSaveTimers();
      setHeldDrafts((prev) => ({ ...prev, ...entries }));
      clearDraftsForPaths(paths);
    },
    [cancelSaveTimers, clearDraftsForPaths],
  );

  // When a poll detects readOnly mid-edit, move drafts into heldDrafts immediately.
  useEffect(() => {
    const isReadOnly = Boolean(sources?.readOnly);
    if (isReadOnly && !wasReadOnlyRef.current && Object.keys(drafts).length > 0) {
      holdUnsavedDrafts(drafts);
    }
    wasReadOnlyRef.current = isReadOnly;
  }, [sources?.readOnly, drafts, holdUnsavedDrafts]);

  const selectedFile = sources?.files.find((entry) => entry.path === selected) ?? null;
  const heldForSelected = selected !== null ? heldDrafts[selected] : undefined;
  const serverContent = selectedFile?.content;
  const showLockedBanner = Boolean(sources?.readOnly && heldForSelected !== undefined);
  const showPostRoundDiff = Boolean(
    !sources?.readOnly &&
    heldForSelected !== undefined &&
    serverContent !== undefined &&
    heldForSelected !== serverContent,
  );
  const showSelfWarning = Boolean(sources?.agentRound && !sources.readOnly);

  const dropHeldForSelected = useCallback(() => {
    if (selected === null) return;
    setHeldDrafts((prev) => {
      if (!(selected in prev)) return prev;
      const next = { ...prev };
      delete next[selected];
      return next;
    });
  }, [selected]);

  const restoreHeldForSelected = useCallback(() => {
    if (selected === null || heldForSelected === undefined) return;
    applyRestoredDraft(selected, heldForSelected);
    dropHeldForSelected();
  }, [selected, heldForSelected, applyRestoredDraft, dropHeldForSelected]);

  return {
    heldForSelected,
    serverContent,
    showLockedBanner,
    showPostRoundDiff,
    showSelfWarning,
    holdUnsavedDrafts,
    dropHeldForSelected,
    restoreHeldForSelected,
  };
}
