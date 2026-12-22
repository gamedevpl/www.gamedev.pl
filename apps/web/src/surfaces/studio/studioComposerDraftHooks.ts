import { createContext, useContext, useEffect, useRef } from 'react';
import type { ComposerAttachment } from './composerAttachments.js';

export type PersistedComposerDraft = {
  text: string;
  attachments: ComposerAttachment[];
};

export type StudioComposerDraftStore = {
  getDraft: (token: string) => PersistedComposerDraft | undefined;
  setDraft: (token: string, draft: PersistedComposerDraft) => void;
  clearDraft: (token: string) => void;
};

export const StudioComposerDraftContext = createContext<StudioComposerDraftStore | null>(null);

export function useStudioComposerDraftStore(): StudioComposerDraftStore | null {
  return useContext(StudioComposerDraftContext);
}

// Syncs composer text and attachments into StudioComposerDraftContext per token.
export function useSyncedComposerDraft(
  token: string,
  text: string,
  setText: (value: string) => void,
  attachments: ComposerAttachment[],
  restoreAttachments: (items: ComposerAttachment[]) => void,
  resetAttachments: () => void,
): StudioComposerDraftStore | null {
  const store = useStudioComposerDraftStore();
  const tokenRef = useRef(token);

  useEffect(() => {
    if (tokenRef.current === token) return;
    tokenRef.current = token;
    const saved = store?.getDraft(token);
    setText(saved?.text ?? '');
    if (saved && saved.attachments.length > 0) restoreAttachments(saved.attachments);
    else resetAttachments();
  }, [token, store, setText, restoreAttachments, resetAttachments]);

  useEffect(() => {
    if (!store || tokenRef.current !== token) return;
    store.setDraft(token, { text, attachments });
  }, [store, token, text, attachments]);

  return store;
}
