import { storeAppsPrivacyEn } from './store-apps.en.js';
import type { LegalSection } from './types.js';

// English translation; the Polish text in studio-app.pl.ts is binding.
const studioAppPrivacyEn: LegalSection = {
  id: 'appka-studio',
  heading: '14. The Gamedev.pl Studio app',
  blocks: [
    {
      kind: 'p',
      text: 'Gamedev.pl Studio is our app for making games. It uses your account in the Service, so sections 1–12 apply to it and section 13 does not. In addition:',
    },
    {
      kind: 'ul',
      items: [
        'We only receive the photos, sketches and files you add yourself. Dictation runs on your device and we do not receive recordings.',
        'Before the app passes your content to the AI providers in section 6, it asks for your consent. You can withdraw it in the app.',
        'The app has no advertising and does not track you across other apps or websites.',
      ],
    },
  ],
};

// The site and the app both collect these.
export const communityRowsEn: string[][] = [
  [
    'Content reports and blocks: the reported content, the reason and description, the blocked person, your account identifier',
    'Acting on abuse',
    'Art. 6(1)(c) — legal obligation (Digital Services Act) and (f) — our legitimate interest in keeping the Service safe',
    'Until you delete your account; a block also until you lift it',
  ],
  [
    'Change proposals and working on a game together: the proposal and conversation, invitations, role in the game, account identifier. The game’s owner sees the proposal, and your public name may be visible to the team and on the game',
    'Working on games together',
    'Art. 6(1)(b) — performance of a contract',
    'Until you delete your account; team membership also until you leave the game',
  ],
];

export const appSectionsEn: LegalSection[] = [storeAppsPrivacyEn, studioAppPrivacyEn];
