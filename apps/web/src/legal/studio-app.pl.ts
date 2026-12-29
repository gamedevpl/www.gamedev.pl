import { storeAppsPrivacyPl } from './store-apps.pl.js';
import type { LegalSection } from './types.js';

// The Studio app uses the account, unlike the games in section 13.
const studioAppPrivacyPl: LegalSection = {
  id: 'appka-studio',
  heading: '14. Aplikacja Gamedev.pl Studio',
  blocks: [
    {
      kind: 'p',
      text:
        'Gamedev.pl Studio to nasza aplikacja na telefony, tablety i Maca do tworzenia gier w Serwisie. ' +
        'Działa na tym samym koncie co strona, dlatego stosują się do niej sekcje 1–12, a nie sekcja 13. ' +
        'Dodatkowo:',
    },
    {
      kind: 'ul',
      items: [
        'Zdjęcia i szkice. Aplikacja wysyła do nas tylko te zdjęcia i szkice, które sam(a) dołączysz do ' +
          'pomysłu lub wiadomości. Trafiają do agenta AI razem z opisem gry, tak jak opisano w sekcji 4.',
        'Dyktowanie. Mowa jest zamieniana na tekst na Twoim urządzeniu. Nagrania nie trafiają do nas ani ' +
          'do dostawców AI; dostajemy tylko tekst, który wyślesz.',
        'Powiadomienia. Jeśli je włączysz, przechowujemy token powiadomień Twojego urządzenia i wysyłamy ' +
          'je przez Apple albo Google. Podstawą jest Twoja zgoda; token usuwamy, gdy wyłączysz ' +
          'powiadomienia, wygaśnie albo usuniesz konto.',
        'Zgoda na AI. Zanim cokolwiek trafi do naszego AI (pomysł, wiadomość, zdjęcie, kod lub ustawienia gry), ' +
          'aplikacja pyta o zgodę na przekazywanie treści dostawcom AI wymienionym w sekcji 6. Zgoda jest osobna ' +
          'dla każdego konta, zapisana tylko na Twoim urządzeniu, i możesz ją cofnąć w aplikacji. Gdy zmieni się ' +
          'lista dostawców, zapytamy ponownie. Nie dotyczy to Twojego własnego asystenta AI z sekcji 5.',
        'Aplikacja nie zawiera reklam, nie używa identyfikatora reklamowego i nie śledzi Cię w innych ' +
          'aplikacjach ani na innych stronach.',
        'Konto usuniesz także w aplikacji, na zasadach z sekcji 9.',
      ],
    },
  ],
};

// Reports come from the site and the app alike.
export const contentReportsRowPl: string[] = [
  'Zgłoszenia treści: powód, Twój opis i — gdy zgłaszasz wiadomość AI — jej tekst, wraz z identyfikatorem konta',
  'Sprawdzenie zgłoszonej treści i usunięcie jej, jeśli łamie zasady lub prawo',
  'art. 6 ust. 1 lit. c — obowiązek prawny (akt o usługach cyfrowych) oraz lit. f — nasz prawnie ' +
    'uzasadniony interes w bezpieczeństwie Serwisu',
  'Do usunięcia konta',
];

export const appSectionsPl: LegalSection[] = [storeAppsPrivacyPl, studioAppPrivacyPl];
