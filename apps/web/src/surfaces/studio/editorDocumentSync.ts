import type { MutableRefObject } from 'react';
import { putEditorDraft, type EditorContentDoc, type StudioApiError } from '../../studioApi.js';
import { recordEditorStep } from '../../visitTelemetry.js';
import type { EditorDocumentSaveState } from './useEditorDocument.js';

export type WriteOutcome = 'saved' | 'stale' | 'failed';

export async function writeEditorDraftOnce({
  slug,
  overwrite,
  contentRef,
  revisionRef,
  setRevision,
  setSaveStateSync,
  setSaveProblems,
}: {
  slug: string;
  overwrite: boolean;
  contentRef: MutableRefObject<EditorContentDoc>;
  revisionRef: MutableRefObject<number>;
  setRevision: (rev: number) => void;
  setSaveStateSync: (next: EditorDocumentSaveState) => void;
  setSaveProblems: (problems: string[]) => void;
}): Promise<WriteOutcome> {
  setSaveStateSync('saving');
  setSaveProblems([]);
  const sent = contentRef.current;
  try {
    const saved = await putEditorDraft(slug, sent, overwrite ? undefined : revisionRef.current);
    setRevision(saved.revision);
    revisionRef.current = saved.revision;
    recordEditorStep('draft_saved');
    const current = contentRef.current === sent;
    setSaveStateSync(current ? 'saved' : 'dirty');
    return current ? 'saved' : 'stale';
  } catch (error) {
    const status = (error as StudioApiError).status;
    if (status === 409) setSaveStateSync('conflict');
    else {
      setSaveStateSync('error');
      const problems = (error as StudioApiError).problems;
      setSaveProblems(problems && problems.length > 0 ? problems : [(error as Error).message]);
    }
    return 'failed';
  }
}

export type EnsureSavedDeps = {
  saveStateRef: MutableRefObject<EditorDocumentSaveState>;
  timerRef: MutableRefObject<number | null>;
  tailRef: MutableRefObject<Promise<boolean>>;
  saveNow: (overwrite?: boolean) => Promise<boolean>;
  maxAttempts: number;
};

// Waits for in-flight saves without overwriting a 409 conflict.
export async function ensureEditorDocumentSaved({
  saveStateRef,
  timerRef,
  tailRef,
  saveNow,
  maxAttempts,
}: EnsureSavedDeps): Promise<'ok' | 'conflict' | 'error'> {
  const currentState = (): EditorDocumentSaveState => saveStateRef.current;
  if (currentState() === 'conflict') return 'conflict';
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    await tailRef.current;
    const state = currentState();
    if (state === 'conflict') return 'conflict';
    if (timerRef.current !== null || state === 'dirty' || state === 'error') {
      await saveNow();
      const after = currentState();
      if (after === 'conflict') return 'conflict';
      if ((after === 'saved' || after === 'clean') && timerRef.current === null) return 'ok';
      if (after === 'error') return 'error';
      continue;
    }
    if (state === 'saved' || state === 'clean') return 'ok';
    if (state === 'saving') continue;
    return 'error';
  }
  return currentState() === 'conflict' ? 'conflict' : 'error';
}
