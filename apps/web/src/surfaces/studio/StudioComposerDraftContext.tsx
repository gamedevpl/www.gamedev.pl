import { useMemo, useRef, type ReactNode } from 'react';
import {
  StudioComposerDraftContext,
  type PersistedComposerDraft,
  type StudioComposerDraftStore,
} from './studioComposerDraftHooks.js';

// Preserves unsent chat text and attachments across Build/Edit/Manage switches.
export function StudioComposerDraftProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Map<string, PersistedComposerDraft>>(new Map());
  const api = useMemo<StudioComposerDraftStore>(
    () => ({
      getDraft: (token) => storeRef.current.get(token),
      setDraft: (token, draft) => {
        if (draft.text.length === 0 && draft.attachments.length === 0) {
          storeRef.current.delete(token);
        } else {
          storeRef.current.set(token, draft);
        }
      },
      clearDraft: (token) => {
        storeRef.current.delete(token);
      },
    }),
    [],
  );
  return <StudioComposerDraftContext.Provider value={api}>{children}</StudioComposerDraftContext.Provider>;
}
