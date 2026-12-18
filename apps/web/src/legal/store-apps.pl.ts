import type { LegalSection } from './types.js';
import { CONTACT_EMAIL } from './operator.js';

const MAIL = `[${CONTACT_EMAIL}](mailto:${CONTACT_EMAIL})`;

// Games sold through app stores, outside the site-only sections.
export const storeAppsTermsPl: LegalSection = {
  id: 'aplikacje',
  heading: '15. Gry w sklepach z aplikacjami',
  blocks: [
    {
      kind: 'p',
      text:
        'Usługodawca wydaje także gry jako aplikacje w sklepach z aplikacjami, w szczególności Google Play i ' +
        'Apple App Store („Aplikacje”). Wydawcą i sprzedawcą Aplikacji jest Usługodawca. Korzystanie z Aplikacji ' +
        'nie wymaga konta w Serwisie. Postanowienia Regulaminu dotyczące konta, tworzenia gier, propozycji zmian ' +
        'i moderacji treści użytkowników stosuje się wyłącznie do Serwisu.',
    },
    {
      kind: 'p',
      text:
        'Aplikacja może być bezpłatna, płatna jednorazowo albo oferować jednorazowy zakup odblokowujący pełną ' +
        'wersję. Cenę wraz z podatkami sklep pokazuje przed zakupem. Płatność, dostarczenie Aplikacji i zwroty ' +
        'obsługuje sklep na zasadach swojego regulaminu; licencję na korzystanie z Aplikacji określają warunki ' +
        'tego sklepu. Aplikacje nie zawierają reklam.',
    },
    {
      kind: 'p',
      text:
        'Powyższe nie ogranicza praw konsumenta wynikających z bezwzględnie obowiązujących przepisów, w tym ' +
        'uprawnień z tytułu niezgodności treści cyfrowej z umową. Reklamacje dotyczące Aplikacji możesz składać ' +
        `na adres ${MAIL}; rozpatrujemy je w terminie 14 dni, tak jak opisano w punkcie 10. Podaj nazwę ` +
        'Aplikacji, sklep i opis problemu.',
    },
    {
      kind: 'p',
      text:
        'Wiek, dla którego Aplikacja jest przeznaczona, wskazuje jej oznaczenie w sklepie. Wymóg ukończenia ' +
        '16 lat z punktu 5 dotyczy konta w Serwisie, a nie Aplikacji. Zakupów w Aplikacjach przeznaczonych dla ' +
        'dzieci dokonuje rodzic lub opiekun.',
    },
  ],
};

export const storeAppsPrivacyPl: LegalSection = {
  id: 'aplikacje',
  heading: '13. Gry w sklepach z aplikacjami',
  blocks: [
    {
      kind: 'p',
      text:
        'Ta sekcja dotyczy gier, które wydajemy jako aplikacje w sklepach z aplikacjami, w szczególności ' +
        'Google Play i Apple App Store („Aplikacje”). Pozostałe sekcje opisują Serwis i stosują się do ' +
        'Aplikacji tylko wtedy, gdy ta sekcja tak stanowi.',
    },
    {
      kind: 'ul',
      items: [
        'Aplikacje nie wymagają konta i działają bez połączenia z naszymi serwerami. Nie zbieramy za ich ' +
          'pośrednictwem danych osobowych.',
        'Aplikacje nie zawierają reklam ani zewnętrznych narzędzi analitycznych i nie używają identyfikatora ' +
          'reklamowego.',
        'Postęp gry i ustawienia są zapisywane na Twoim urządzeniu; nie trafiają do nas. System urządzenia może ' +
          'objąć je kopią zapasową urządzenia w Twoim koncie Google lub Apple i przywrócić po ponownej ' +
          'instalacji. Kopiami zarządzasz w ustawieniach urządzenia.',
      ],
    },
    {
      kind: 'p',
      text:
        'Zakupy. Płatność za Aplikację lub zakup w Aplikacji obsługuje operator sklepu (Google albo Apple), ' +
        'który przetwarza Twoje dane jako odrębny administrator, na zasadach własnej polityki prywatności. Nie ' +
        'otrzymujemy danych Twojej karty ani konta w sklepie. Od sklepu dostajemy informacje o transakcjach ' +
        'potrzebne do rozliczeń i rozpatrywania reklamacji; przetwarzamy je na podstawie art. 6 ust. 1 lit. b ' +
        'i c RODO przez okres wymagany przepisami podatkowymi i rachunkowymi.',
    },
    {
      kind: 'p',
      text:
        'Usługi platformy. Jeżeli Aplikacja korzysta z rankingów lub osiągnięć platformy (na przykład Apple ' +
        'Game Center), Twój pseudonim i wyniki przetwarza operator tej platformy na własnych zasadach. ' +
        'Korzystanie z tych usług jest dobrowolne.',
    },
    {
      kind: 'p',
      text:
        'Dzieci. Część Aplikacji jest przeznaczona także dla dzieci. Takie Aplikacje nie zbierają danych ' +
        'osobowych, nie zawierają reklam, a zakupy i linki zewnętrzne są w nich dostępne dopiero po przejściu ' +
        'zabezpieczenia rodzicielskiego. Ograniczenie wieku z sekcji 11 dotyczy Serwisu, nie Aplikacji.',
    },
    {
      kind: 'p',
      text:
        `Kontakt. Jeżeli napiszesz do nas w sprawie Aplikacji na ${MAIL}, przetwarzamy Twój adres e-mail i ` +
        'treść wiadomości, żeby odpowiedzieć, tak jak opisano w sekcji 2. Przysługują Ci prawa opisane w ' +
        'sekcji 8.',
    },
  ],
};
