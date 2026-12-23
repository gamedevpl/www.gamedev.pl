import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { putEditorDraft, type EditorContentDoc, type StudioApiError } from '../../studioApi.js';
import { recordEditorStep } from '../../visitTelemetry.js';
import { ensureEditorDocumentSaved, writeEditorDraftOnce } from './editorDocumentSync.js';

export type EditorDocumentSaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error';

type EditorDocumentOptions = {
  slug: string;
  onPush?: (content: EditorContentDoc) => void;
  autosaveMs?: number;
};

// Enough to outlast a burst of edits landing during one request.
const FLUSH_ATTEMPTS = 3;

export function useEditorDocument({ slug, onPush, autosaveMs = 1500 }: EditorDocumentOptions) {
  const [content, setContentState] = useState<EditorContentDoc>({});
  const [revision, setRevision] = useState(0);
  const [saveState, setSaveState] = useState<EditorDocumentSaveState>('clean');
  const saveStateRef = useRef<EditorDocumentSaveState>('clean');
  const setSaveStateSync = useCallback((next: EditorDocumentSaveState) => {
    saveStateRef.current = next;
    setSaveState(next);
  }, []);
  const [saveProblems, setSaveProblems] = useState<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const contentRef = useRef(content);
  contentRef.current = content;
  const revisionRef = useRef(revision);
  revisionRef.current = revision;
  const timerRef = useRef<number | null>(null);
  const tailRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const pastRef = useRef<EditorContentDoc[]>([]);
  const futureRef = useRef<EditorContentDoc[]>([]);

  const refreshHistory = useCallback(() => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  const setContent: Dispatch<SetStateAction<EditorContentDoc>> = useCallback(
    (nextValue) => {
      // Resolved outside React updaters: callers push to the game.
      const current = contentRef.current;
      const next = typeof nextValue === 'function' ? nextValue(current) : nextValue;
      if (next === current) return;
      pastRef.current = [...pastRef.current.slice(-49), current];
      futureRef.current = [];
      contentRef.current = next;
      setContentState(next);
      refreshHistory();
    },
    [refreshHistory],
  );

  const reset = useCallback(
    (next: EditorContentDoc, nextRevision: number, unsaved = false) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setContentState(next);
      contentRef.current = next;
      setRevision(nextRevision);
      revisionRef.current = nextRevision;
      pastRef.current = [];
      futureRef.current = [];
      refreshHistory();
      setSaveProblems([]);
      setSaveStateSync(unsaved ? 'dirty' : 'clean');
    },
    [refreshHistory, setSaveStateSync],
  );

  const writeDraft = useCallback(
    (overwrite: boolean) =>
      writeEditorDraftOnce({
        slug,
        overwrite,
        contentRef,
        revisionRef,
        setRevision,
        setSaveStateSync,
        setSaveProblems,
      }),
    [slug, setSaveStateSync],
  );

  const flush = useCallback(
    async (overwrite: boolean): Promise<boolean> => {
      for (let attempt = 0; attempt < FLUSH_ATTEMPTS; attempt += 1) {
        const outcome = await writeDraft(overwrite);
        if (outcome !== 'stale') return outcome === 'saved';
      }
      return false;
    },
    [writeDraft],
  );

  const saveNow = useCallback(
    (overwrite = false): Promise<boolean> => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const attempt = tailRef.current.then(() => flush(overwrite));
      tailRef.current = attempt.catch(() => false);
      return attempt;
    },
    [flush],
  );

  const ensureSaved = useCallback(
    () => ensureEditorDocumentSaved({ saveStateRef, timerRef, tailRef, saveNow, maxAttempts: FLUSH_ATTEMPTS }),
    [saveNow],
  );

  const scheduleSave = useCallback(() => {
    setSaveStateSync('dirty');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void saveNow();
    }, autosaveMs);
  }, [autosaveMs, saveNow, setSaveStateSync]);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return false;
    futureRef.current = [...futureRef.current.slice(-49), contentRef.current];
    setContentState(previous);
    contentRef.current = previous;
    onPush?.(previous);
    scheduleSave();
    refreshHistory();
    recordEditorStep('undo_used');
    return true;
  }, [onPush, refreshHistory, scheduleSave]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return false;
    pastRef.current = [...pastRef.current.slice(-49), contentRef.current];
    setContentState(next);
    contentRef.current = next;
    onPush?.(next);
    scheduleSave();
    refreshHistory();
    return true;
  }, [onPush, refreshHistory, scheduleSave]);

  const markError = useCallback(
    (error: unknown) => {
      setSaveStateSync('error');
      const probs = (error as StudioApiError).problems;
      setSaveProblems(probs?.length ? probs : [error instanceof Error ? error.message : String(error)]);
    },
    [setSaveStateSync],
  );

  useEffect(
    () => () => {
      if (timerRef.current === null) return;
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      void putEditorDraft(slug, contentRef.current, revisionRef.current, { keepalive: true }).catch(() => {});
    },
    [slug],
  );

  return {
    content,
    setContent,
    contentRef,
    revision,
    saveState,
    saveProblems,
    saveNow,
    ensureSaved,
    scheduleSave,
    reset,
    undo,
    redo,
    canUndo,
    canRedo,
    markError,
  };
}
