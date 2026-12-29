import { storeAppsPrivacyEn } from './store-apps.en.js';
import type { LegalSection } from './types.js';

// English translation; the Polish text in studio-app.pl.ts is binding.
const studioAppPrivacyEn: LegalSection = {
  id: 'appka-studio',
  heading: '14. The Gamedev.pl Studio app',
  blocks: [
    {
      kind: 'p',
      text:
        'Gamedev.pl Studio is our app for phones, tablets and the Mac for making games in the Service. It ' +
        'uses the same account as the website, so sections 1–12 apply to it and section 13 does not. In ' +
        'addition:',
    },
    {
      kind: 'ul',
      items: [
        'Photos and sketches. The app sends us only the photos and sketches you attach to an idea or a ' +
          'message. They reach the AI agent together with the game description, as described in section 4.',
        'Dictation. Speech is turned into text on your device. Recordings do not reach us or the AI ' +
          'providers; we only receive the text you send.',
        'Notifications. If you turn them on, we store your device’s notification token and send them ' +
          'through Apple or Google. The basis is your consent; we delete the token when you turn ' +
          'notifications off, when it expires or when you delete your account.',
        'AI consent. Before anything reaches our AI (an idea, a message, a photo, code or game settings), the app ' +
          'asks for your consent to pass content to the AI providers listed in section 6. The consent is separate ' +
          'for each account, stored only on your device, and you can withdraw it in the app. If the list of ' +
          'providers changes, we ask again. This does not cover your own AI assistant from section 5.',
        'The app contains no advertising, does not use the advertising identifier and does not track you ' +
          'across other apps or websites.',
        'You can also delete your account in the app, on the terms in section 9.',
      ],
    },
  ],
};

// Reports come from the site and the app alike.
export const contentReportsRowEn: string[] = [
  'Content reports: the reason, your description and, when you report an AI message, its text, with your account identifier',
  'Checking the reported content and removing it if it breaks the rules or the law',
  'Art. 6(1)(c) — legal obligation (Digital Services Act) and (f) — our legitimate interest in keeping the ' +
    'Service safe',
  'Until you delete your account',
];

export const appSectionsEn: LegalSection[] = [storeAppsPrivacyEn, studioAppPrivacyEn];
