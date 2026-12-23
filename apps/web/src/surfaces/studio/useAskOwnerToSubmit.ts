import { useState } from 'react';
import { askOwnerToSubmit } from '../../editorInviteApi.js';

export type AskOwnerState = 'idle' | 'sending' | 'sent' | 'failed';

// Kept per game: a late answer must not mark another one.
export function useAskOwnerToSubmit(slug: string | undefined): { state: AskOwnerState; ask: () => Promise<void> } {
  const [bySlug, setBySlug] = useState<Record<string, AskOwnerState>>({});
  const state = (slug && bySlug[slug]) || 'idle';
  const ask = async () => {
    if (!slug || state === 'sending' || state === 'sent') return;
    const note = (next: AskOwnerState) => setBySlug((all) => ({ ...all, [slug]: next }));
    note('sending');
    try {
      await askOwnerToSubmit(slug);
      note('sent');
    } catch {
      note('failed');
    }
  };
  return { state, ask };
}
