import { useCallback, useState, type MutableRefObject } from 'react';
import { readChosenGameLanguage, rememberChosenGameLanguage, type ReportedLanguages } from './gameLanguage.js';
import { postGameHostMessage } from './gamePlayer.js';

export type GameLanguage = {
  options: string[];
  current: string | null;
  documentLanguage: string | null;
  choose: (code: string) => void;
};

// Independent of the site language; drafts have no slug and forget it.
export function useGameLanguage(
  slug: string | undefined,
  frameRef: MutableRefObject<HTMLIFrameElement | null>,
  reported: ReportedLanguages | null,
): GameLanguage {
  // Changing this rebuilds the document; live switches leave it alone.
  const [documentLanguage, setDocumentLanguage] = useState(() => (slug ? readChosenGameLanguage(slug) : null));
  const live = reported?.live ?? false;

  const choose = useCallback(
    (code: string) => {
      if (slug) rememberChosenGameLanguage(slug, code);
      if (live) postGameHostMessage(frameRef.current, { type: 'setLanguage', language: code });
      else setDocumentLanguage(code);
    },
    [slug, live, frameRef],
  );

  return { options: reported?.languages ?? [], current: reported?.current ?? null, documentLanguage, choose };
}
