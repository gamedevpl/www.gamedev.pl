import { useEffect, useState } from 'react';
import { askOwnerToSubmit } from '../../editorInviteApi.js';

export type AskOwnerState = 'idle' | 'sending' | 'sent' | 'failed';

export function useAskOwnerToSubmit(slug: string | undefined): { state: AskOwnerState; ask: () => Promise<void> } {
  const [state, setState] = useState<AskOwnerState>('idle');
  useEffect(() => setState('idle'), [slug]);
  const ask = async () => {
    if (!slug || state === 'sending' || state === 'sent') return;
    setState('sending');
    try {
      await askOwnerToSubmit(slug);
      setState('sent');
    } catch {
      setState('failed');
    }
  };
  return { state, ask };
}
