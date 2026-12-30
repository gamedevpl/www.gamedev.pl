import { storeAppsPrivacyPl } from './store-apps.pl.js';
import type { LegalSection } from './types.js';

// The Studio app uses the account, unlike the games in section 13.
const studioAppPrivacyPl: LegalSection = {
  id: 'appka-studio',
  heading: '14. Aplikacja Gamedev.pl Studio',
  blocks: [
    {
      kind: 'p',
      text: 'Gamedev.pl Studio to nasza aplikacja do tworzenia gier. Działa na koncie z Serwisu, więc stosują się do niej sekcje 1–12, a nie sekcja 13. Dodatkowo:',
    },
    {
      kind: 'ul',
      items: [
        'Dostajemy tylko te zdjęcia, szkice i pliki, które sam(a) dodasz. Dyktowanie działa na Twoim urządzeniu, nagrań nie dostajemy.',
        'Zanim aplikacja przekaże Twoje treści dostawcom AI z sekcji 6, prosi o zgodę. Możesz ją cofnąć w aplikacji.',
        'Aplikacja nie ma reklam i nie śledzi Cię w innych aplikacjach ani na innych stronach.',
      ],
    },
  ],
};

// The site and the app both collect these.
export const communityRowsPl: string[][] = [
  [
    'Zgłoszenia treści i blokady: zgłaszana treść, powód i opis, zablokowana osoba, identyfikator konta',
    'Reagowanie na nadużycia',
    'art. 6 ust. 1 lit. c — obowiązek prawny (akt o usługach cyfrowych) oraz lit. f — nasz prawnie uzasadniony interes w bezpieczeństwie Serwisu',
    'Do usunięcia konta, a blokada także do jej cofnięcia',
  ],
  [
    'Propozycje zmian i współpraca nad grą: treść propozycji i rozmowy, zaproszenia, rola w grze, identyfikator konta. Propozycję widzi właściciel gry, a Twoja publiczna nazwa może być widoczna dla zespołu i przy grze',
    'Wspólna praca nad grami',
    'art. 6 ust. 1 lit. b — wykonanie umowy',
    'Do usunięcia konta, a udział w zespole także do odejścia z gry',
  ],
];

export const appSectionsPl: LegalSection[] = [storeAppsPrivacyPl, studioAppPrivacyPl];
